import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  Catalog, CatalogFull, CourseFull, FileExpect, MissionFull, MissionRef, MissionTest, ModuleFull, ModuleRef,
} from '@shared/course';
import { glossaryTerms } from '@shared/markup';

/** A problem in the course files; the message names the file. */
export class ContentError extends Error {
  constructor(file: string, reason: string) {
    super(`${file} : ${reason}`);
    this.name = 'ContentError';
  }
}

const ID = /^[a-z0-9][a-z0-9-]*$/;

async function readJson(root: string, rel: string): Promise<any> {
  let text: string;
  try {
    text = await readFile(join(root, rel), 'utf8');
  } catch {
    throw new ContentError(rel, 'fichier introuvable');
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ContentError(rel, 'JSON invalide');
  }
}

function check(cond: unknown, file: string, reason: string): asserts cond {
  if (!cond) throw new ContentError(file, reason);
}

const isStr = (v: unknown): v is string => typeof v === 'string';
const isStrArray = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);

function checkId(id: unknown, file: string): asserts id is string {
  check(isStr(id) && ID.test(id), file, `id invalide « ${String(id)} »`);
}

function checkName(name: string, file: string): void {
  check(name && !name.includes('/') && name !== '..' && !name.startsWith('.'), file, `nom de rendu invalide « ${name} »`);
}

function checkExpect(e: FileExpect, file: string): void {
  check(e && isStr(e.path) && e.path.length > 0, file, 'un test de fichier n\'a pas de chemin');
}

function checkSetupPath(rel: string, file: string): void {
  check(rel && !rel.startsWith('/') && !rel.split('/').includes('..'), file, `chemin de préparation invalide « ${rel} »`);
}

/** Options shared by 'script' and 'command'. */
function checkRunOptions(t: Record<string, any>, file: string): void {
  check(!(t.stdout !== undefined && t.reference !== undefined), file, `le test « ${t.name} » a à la fois stdout et reference`);
  check(t.stdout === undefined || isStr(t.stdout), file, 'stdout invalide');
  check(t.reference === undefined || isStr(t.reference), file, 'reference invalide');
  check(t.setupScript === undefined || isStr(t.setupScript), file, 'setupScript invalide');
  check(t.compare === undefined || t.compare === 'exact' || t.compare === 'sorted-lines', file, 'compare invalide');
  check(t.args === undefined || isStrArray(t.args), file, 'args invalide');
  check(t.timeoutMs === undefined || (Number.isInteger(t.timeoutMs) && t.timeoutMs > 0), file, 'timeoutMs invalide');
  for (const [rel, spec] of Object.entries<any>(t.setup ?? {})) {
    checkSetupPath(rel, file);
    check(isStr(spec) || (spec && typeof spec === 'object'), file, `préparation invalide pour « ${rel} »`);
  }
  for (const [name, body] of Object.entries<any>(t.fakeCommands ?? {})) {
    check(name && !name.includes('/') && isStr(body), file, `fausse commande invalide « ${name} »`);
  }
  for (const e of t.files ?? []) checkExpect(e, file);
}

async function loadMission(root: string, dir: string, id: string, points: number, glossary: Record<string, string>): Promise<MissionFull> {
  const file = `${dir}/${id}/mission.json`;
  const j = await readJson(root, file);
  check(isStr(j.title) && isStr(j.idea), file, 'titre ou idée manquant');
  check(j.example && isStr(j.example.language) && Array.isArray(j.example.lines), file, 'exemple invalide');
  const lines = j.example.lines as unknown[];
  check(lines.every((l: any) => l && isStr(l.code) && isStr(l.explain)), file, 'ligne d\'exemple invalide');
  check(isStrArray(j.steps) && j.steps.length >= 3 && j.steps.length <= 5, file, 'il faut 3 à 5 étapes');
  check(isStrArray(j.hints) && j.hints.length === 3, file, 'il faut exactement 3 indices');
  check(isStrArray(j.rendu) && j.rendu.length > 0, file, 'rendu vide');
  for (const n of j.rendu) checkName(n, file);
  check(j.editorFile === null || j.rendu.includes(j.editorFile), file, 'editorFile doit être null ou dans rendu');
  check(Array.isArray(j.tests) && j.tests.length > 0, file, 'aucun test');
  if (j.given !== undefined) {
    check(j.given && typeof j.given === 'object' && !Array.isArray(j.given) && Object.values(j.given).every(isStr), file, 'given invalide');
    for (const n of Object.keys(j.given)) checkName(n, file);
  }
  check(j.needsGit === undefined || typeof j.needsGit === 'boolean', file, 'needsGit doit être true ou false');
  const tests = j.tests as MissionTest[];
  const texts: string[] = [j.idea, ...lines.map((l: any) => l.explain), ...j.steps, ...j.hints];
  for (const t of tests) {
    check(t && isStr(t.name), file, 'test sans nom');
    if (t.hint !== undefined) {
      check(isStr(t.hint), file, 'indice de test invalide');
      texts.push(t.hint);
    }
    if (t.kind === 'file') {
      checkExpect(t.expect, file);
      check(j.rendu.includes(t.expect.path.split('/')[0]), file, `le test « ${t.name} » vise un fichier hors du rendu`);
    } else if (t.kind === 'script') {
      check(isStr(t.script) && j.rendu.includes(t.script), file, `le script « ${t.script} » n'est pas dans le rendu`);
      checkRunOptions(t, file);
    } else if (t.kind === 'command') {
      check(isStr(t.run), file, `le test « ${t.name} » n'a pas de commande`);
      check(isStrArray(t.uses) && t.uses.length > 0 && t.uses.every((u) => j.rendu.includes(u)), file, `« uses » du test « ${t.name} » doit être non vide et dans le rendu`);
      checkRunOptions(t, file);
    } else if (t.kind === 'tar') {
      check(isStr(t.archive) && j.rendu.includes(t.archive), file, `l'archive « ${t.archive} » n'est pas dans le rendu`);
      check(Array.isArray(t.entries), file, `entries invalide pour « ${t.name} »`);
      for (const e of t.entries) checkExpect(e, file);
    } else {
      throw new ContentError(file, `type de test inconnu « ${(t as any).kind} »`);
    }
  }
  for (const text of texts) {
    for (const term of glossaryTerms(text)) {
      check(Object.hasOwn(glossary, term), file, `mot « ${term} » absent du glossaire`);
    }
  }
  return {
    id, points, title: j.title, idea: j.idea,
    example: { language: j.example.language, lines: lines as MissionFull['example']['lines'] },
    steps: j.steps, hints: j.hints as [string, string, string], rendu: j.rendu, editorFile: j.editorFile,
    ...(j.given ? { given: j.given as Record<string, string> } : {}),
    ...(j.needsGit !== undefined ? { needsGit: j.needsGit as boolean } : {}), tests,
  };
}

async function loadModule(root: string, course: string, id: string, glossary: Record<string, string>): Promise<ModuleFull> {
  const dir = `${course}/${id}`;
  const file = `${dir}/module.json`;
  const j = await readJson(root, file);
  check(j.id === id && isStr(j.title), file, 'id ou titre invalide');
  check(Array.isArray(j.missions), file, 'liste de missions manquante');
  let sum = 0;
  const missions: MissionFull[] = [];
  for (const m of j.missions) {
    checkId(m?.id, file);
    check(!missions.some((x) => x.id === m.id), file, `la mission « ${m.id} » est écrite deux fois`);
    check(Number.isInteger(m.points) && m.points >= 1, file, `points invalides pour ${m.id}`);
    sum += m.points;
    missions.push(await loadMission(root, dir, m.id, m.points, glossary));
  }
  check(missions.length === 0 || sum === 100, file, `les points font ${sum} au lieu de 100`);
  return { id, title: j.title, missions };
}

export async function loadCatalog(root: string): Promise<CatalogFull> {
  const order = await readJson(root, 'courses.json');
  check(isStrArray(order), 'courses.json', 'il faut une liste d\'identifiants');
  const courses: CourseFull[] = [];
  for (const id of order) {
    checkId(id, 'courses.json');
    const file = `${id}/course.json`;
    const j = await readJson(root, file);
    check(j.id === id && isStr(j.title) && isStr(j.summary), file, 'id, titre ou résumé invalide');
    check(isStrArray(j.requires) && isStrArray(j.modules), file, 'requires ou modules invalide');
    const glossary = await readJson(root, `${id}/glossary.json`);
    check(glossary && typeof glossary === 'object' && Object.values(glossary).every(isStr), `${id}/glossary.json`, 'glossaire invalide');
    const modules: ModuleFull[] = [];
    for (const m of j.modules) {
      checkId(m, file);
      check(!modules.some((x) => x.id === m), file, `le module « ${m} » est écrit deux fois`);
      modules.push(await loadModule(root, id, m, glossary));
    }
    courses.push({ id, title: j.title, summary: j.summary, requires: j.requires, glossary, modules });
  }
  for (const c of courses) {
    for (const r of c.requires) check(courses.some((x) => x.id === r), `${c.id}/course.json`, `cours requis inconnu « ${r} »`);
  }
  return { courses };
}

export function toPublic(c: CatalogFull): Catalog {
  return {
    courses: c.courses.map((course) => ({
      ...course,
      modules: course.modules.map((m) => ({
        ...m,
        missions: m.missions.map(({ tests: _tests, ...info }) => info),
      })),
    })),
  };
}

export function findModule(c: CatalogFull, r: ModuleRef): ModuleFull | null {
  return c.courses.find((x) => x.id === r.course)?.modules.find((m) => m.id === r.module) ?? null;
}

export function findMission(c: CatalogFull, r: MissionRef): MissionFull | null {
  return findModule(c, r)?.missions.find((m) => m.id === r.mission) ?? null;
}
