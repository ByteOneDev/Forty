import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  Catalog, CatalogFull, CheckItem, CheckReport, CourseFull, MissionFull, MissionRef, ModuleFull, ModuleRef,
  MoulinetteOutcome, Progress, SubmitResult,
} from '@shared/course';
import { missionKey, moduleKey } from '@shared/course';
import { cooldownLeftMs, missionState, moduleState } from '@shared/progress';
import { findMission, findModule, toPublic } from './content';
import { gitInstalled } from './git';
import { gradeModule } from './moulinette';
import { loadProgress, saveProgress } from './progress-store';
import { ensureModuleRepo, exportPushed, submit } from './rendu';
import { runChecks } from './runner';

export interface CourseDeps {
  catalog: CatalogFull;
  /** ~/Forty */
  root: string;
  /** <userData>/vogsphere: the bare repos the Moulinette reads */
  vogsphere: string;
  progressFile: string;
  now: () => number;
  cooldownMin: () => Promise<number>;
  git?: { installed(): Promise<boolean> };
}

const NO_GIT = "Git n'est pas encore installé sur ton Mac. Dans le terminal, tape : xcode-select --install";
const LOCKED = "C'est encore fermé.";

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** Never handed in (the module `.gitignore`), so never « en trop ». */
const IGNORED = new Set(['.DS_Store']);

/**
 * The Moulinette refuses any name that is not in the rendu: « Vérifier » says it first.
 * A missing or wrongly cased rendu file is already reported by the tests.
 */
async function extraItems(m: MissionFull, dir: string): Promise<CheckItem[]> {
  const names = await readdir(dir).catch(() => [] as string[]);
  const items: CheckItem[] = [];
  for (const name of names.sort()) {
    if (IGNORED.has(name) || m.rendu.includes(name)) continue;
    if (m.rendu.some((r) => r.toLowerCase() === name.toLowerCase() && !names.includes(r))) continue;
    const isDir = await stat(join(dir, name)).then((s) => s.isDirectory(), () => false);
    items.push({
      name: 'Rien en trop dans le dossier', ok: false,
      message: isDir
        ? `Il y a un dossier en trop dans \`${m.id}\` : \`${name}\`. La Moulinette refuse les fichiers en trop. Efface-le avec \`rm -r\`.`
        : `Il y a un fichier en trop dans \`${m.id}\` : \`${name}\`. La Moulinette refuse les fichiers en trop. Efface-le avec \`rm\`.`,
    });
  }
  return items;
}

export class CourseService {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly pub: Catalog;
  private readonly git: { installed(): Promise<boolean> };
  private readonly running = new Set<string>();
  private readonly repos = new Map<string, Promise<void>>();

  constructor(private deps: CourseDeps) {
    this.pub = toPublic(deps.catalog);
    this.git = deps.git ?? { installed: gitInstalled };
  }

  catalogPublic(): Catalog {
    return this.pub;
  }

  /** Every read and write of progress.json goes through one chain, so no write is lost. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {});
    return next;
  }

  private mutate<T>(fn: (p: Progress) => T): Promise<T> {
    return this.serial(async () => {
      const p = await loadProgress(this.deps.progressFile);
      const out = fn(p);
      await saveProgress(this.deps.progressFile, p);
      return out;
    });
  }

  progress(): Promise<Progress> {
    return this.serial(() => loadProgress(this.deps.progressFile));
  }

  // Refs come from the renderer: they are checked against the catalog before touching the disk.
  private mission(r: MissionRef): MissionFull {
    const m = r && isStr(r.course) && isStr(r.module) && isStr(r.mission) ? findMission(this.deps.catalog, r) : null;
    if (!m) throw new Error('Mission inconnue.');
    return m;
  }

  private module(r: ModuleRef): { mod: ModuleFull; course: CourseFull } {
    const mod = r && isStr(r.course) && isStr(r.module) ? findModule(this.deps.catalog, r) : null;
    if (!mod) throw new Error('Module inconnu.');
    return { mod, course: this.deps.catalog.courses.find((c) => c.id === r.course)! };
  }

  private async assertMissionOpen(r: MissionRef): Promise<void> {
    if (missionState(this.pub, await this.progress(), r) === 'locked') throw new Error(LOCKED);
  }

  private async assertModuleOpen(r: ModuleRef): Promise<void> {
    if (moduleState(this.pub, await this.progress(), r) === 'locked') throw new Error(LOCKED);
  }

  /** One repo setup at a time per module: two at once make Git fail on its lock files. */
  private ensureRepo(r: ModuleRef): Promise<void> {
    const key = moduleKey(r);
    const prev = this.repos.get(key) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(() => ensureModuleRepo(this.moduleDir(r), this.bareDir(r)));
    this.repos.set(key, next);
    return next;
  }

  private moduleDir(r: ModuleRef) { return join(this.deps.root, r.course, r.module); }
  private bareDir(r: ModuleRef) { return join(this.deps.vogsphere, r.course, `${r.module}.git`); }

  async open(r: MissionRef): Promise<{ dir: string }> {
    const m = this.mission(r);
    await this.assertMissionOpen(r);
    const dir = `${r.course}/${r.module}/${r.mission}`;
    await mkdir(join(this.deps.root, dir), { recursive: true });
    // Given files live next to the mission folders, never inside them; an existing one is the student's now.
    const given = Object.entries(m.given ?? {});
    if (given.length > 0) {
      const dest = join(this.moduleDir(r), 'fournis', r.mission);
      await mkdir(dest, { recursive: true });
      for (const [name, content] of given) {
        await writeFile(join(dest, name), content, { encoding: 'utf8', flag: 'wx' }).catch((e) => {
          if (e?.code !== 'EEXIST') throw e;
        });
      }
    }
    // « Vérifier » works without Git: a Git problem must not block the mission (« Rendre » retries).
    if (await this.git.installed()) {
      await this.ensureRepo(r).catch((e) => console.error('[forty] module repo:', e));
    }
    return { dir };
  }

  async setSteps(r: MissionRef, steps: number[]): Promise<void> {
    this.mission(r);
    const clean = Array.isArray(steps) ? steps.filter((s) => Number.isInteger(s) && s >= 0 && s <= 4) : [];
    await this.mutate((p) => {
      const k = missionKey(r);
      p.missions[k] = { ...(p.missions[k] ?? { done: false, hintsShown: 0, steps: [] }), steps: [...new Set(clean)].sort() };
    });
  }

  async revealHint(r: MissionRef): Promise<number> {
    this.mission(r);
    return this.mutate((p) => {
      const k = missionKey(r);
      const cur = p.missions[k] ?? { done: false, hintsShown: 0, steps: [] };
      const hintsShown = Math.min(3, cur.hintsShown + 1);
      p.missions[k] = { ...cur, hintsShown };
      return hintsShown;
    });
  }

  async verify(r: MissionRef): Promise<CheckReport> {
    const m = this.mission(r);
    await this.assertMissionOpen(r);
    if (m.needsGit && !(await this.git.installed())) {
      return { ok: false, items: [{ name: 'Git', ok: false, message: NO_GIT }] };
    }
    const dir = join(this.deps.root, r.course, r.module, r.mission);
    const checks = await runChecks(m.tests, dir);
    const extra = await extraItems(m, dir);
    const report: CheckReport = { ok: checks.ok && extra.length === 0, items: [...checks.items, ...extra] };
    if (report.ok) {
      await this.mutate((p) => {
        const k = missionKey(r);
        p.missions[k] = { ...(p.missions[k] ?? { hintsShown: 0, steps: [] }), done: true };
      });
    }
    return report;
  }

  async submit(r: ModuleRef): Promise<SubmitResult> {
    this.module(r);
    await this.assertModuleOpen(r);
    if (!(await this.git.installed())) return { ok: false, steps: [], message: NO_GIT };
    try {
      await this.ensureRepo(r);
    } catch (e) {
      return { ok: false, steps: [], message: `Le rendu n'a pas pu être préparé : ${e instanceof Error ? e.message : String(e)}` };
    }
    return submit(this.moduleDir(r));
  }

  async moulinette(r: ModuleRef): Promise<MoulinetteOutcome> {
    const { mod, course } = this.module(r);
    await this.assertModuleOpen(r);
    if (!(await this.git.installed())) return { status: 'no-git' };
    const key = moduleKey(r);
    if (this.running.has(key)) throw new Error('La Moulinette tourne déjà.');
    this.running.add(key);
    try {
      const left = cooldownLeftMs(await this.progress(), r, await this.deps.cooldownMin(), this.deps.now());
      if (left > 0) return { status: 'cooldown', waitMin: Math.ceil(left / 60_000) };
      const tmp = await mkdtemp(join(tmpdir(), 'forty-moulinette-'));
      try {
        const commit = await exportPushed(this.bareDir(r), tmp);
        if (!commit) return { status: 'nothing' };
        const at = new Date(this.deps.now());
        const graded = await gradeModule(mod, `${course.title} › ${mod.title}`, tmp, at);
        const run = { at: at.toISOString(), commit, ...graded };
        const validated = await this.mutate((p) => {
          const cur = p.modules[key] ?? { runs: [], validated: false };
          p.modules[key] = { runs: [...cur.runs, run], validated: cur.validated || run.grade >= 50 };
          return p.modules[key].validated;
        });
        return { status: 'done', run, validated };
      } finally {
        await rm(tmp, { recursive: true, force: true });
      }
    } finally {
      this.running.delete(key);
    }
  }
}
