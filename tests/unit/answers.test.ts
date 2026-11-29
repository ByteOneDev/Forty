import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EMPTY_PROGRESS, courseState } from '@shared/progress';
import { toPublic } from '../../src/main/course/content';
import { gradeModule } from '../../src/main/course/moulinette';
import { ensureModuleRepo, exportPushed, submit } from '../../src/main/course/rendu';
import { runChecks } from '../../src/main/course/runner';
import { allMissions, answerDir, build, catalog, makeScratch, wrongFolders } from '../helpers/catalog';

const scratch = makeScratch();
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe('the content shipped with Forty', () => {
  it('loads and starts with the Shell', () => {
    const c = toPublic(catalog);
    expect(c.courses.map((x) => x.id)).toEqual(['shell', 'c', 'git', 'python']);
    expect(courseState(c, EMPTY_PROGRESS, 'shell')).toBe('open');
    for (const id of ['c', 'git', 'python']) {
      expect(courseState(c, EMPTY_PROGRESS, id)).toBe('soon');
      expect(c.courses.find((x) => x.id === id)!.requires).toEqual(['shell']);
    }
  });

  it('marks every mission whose checks call git as needsGit', () => {
    const callsGit = (t: object) => /(^|[\s;&|("])git\s/m.test(JSON.stringify(t).replace(/\\n/g, '\n'));
    for (const { mission, where } of allMissions) {
      if (mission.tests.some(callsGit)) expect(mission.needsGit, where).toBe(true);
    }
  });

  it('gives 100 points per module', () => {
    for (const c of catalog.courses) {
      for (const m of c.modules) {
        expect(m.missions.reduce((s, x) => s + x.points, 0), `${c.id}/${m.id}`).toBe(100);
      }
    }
  });
});

describe('model answers', () => {
  for (const { course, module, mission, where } of allMissions) {
    describe(where, () => {
      const dir = answerDir(course, module, mission.id);

      it('has an answer folder', () => {
        expect(() => readdirSync(join(dir, 'answer'))).not.toThrow();
        expect(wrongFolders(dir).length, 'at least one wrong-* folder').toBeGreaterThan(0);
      });

      it('passes with the model answer', async () => {
        const built = build(join(dir, 'answer'), scratch);
        expect(await runChecks(mission.tests, built)).toMatchObject({ ok: true });
      });

      it('fails on an empty folder', async () => {
        const empty = mkdtempSync(join(scratch, 'empty-'));
        expect((await runChecks(mission.tests, empty)).ok).toBe(false);
      });

      for (const wrong of wrongFolders(dir)) {
        it(`refuses ${wrong}, with a message`, async () => {
          const report = await runChecks(mission.tests, build(join(dir, wrong), scratch));
          expect(report.ok).toBe(false);
          const first = report.items.find((i) => !i.ok);
          expect(first?.message, 'first failed item has a message').toBeTruthy();
        });
      }
    });
  }
});

describe('module round trip (real Git and Moulinette)', () => {
  const saved = process.env.GIT_CONFIG_GLOBAL;
  beforeEach(() => {
    const file = join(mkdtempSync(join(scratch, 'gitcfg-')), 'gitconfig');
    writeFileSync(file, '');
    process.env.GIT_CONFIG_GLOBAL = file;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = saved;
  });

  for (const c of catalog.courses) {
    for (const mod of c.modules) {
      if (mod.missions.length === 0) continue;
      it(`${c.id}/${mod.id} gets 100/100`, async () => {
        const root = mkdtempSync(join(scratch, 'round-'));
        const moduleDir = join(root, c.id, mod.id);
        const bareDir = join(root, 'vogsphere', c.id, `${mod.id}.git`);
        await ensureModuleRepo(moduleDir, bareDir);
        for (const m of mod.missions) {
          const built = build(join(answerDir(c.id, mod.id, m.id), 'answer'), scratch);
          mkdirSync(join(moduleDir, m.id), { recursive: true });
          cpSync(built, join(moduleDir, m.id), { recursive: true, preserveTimestamps: true });
        }
        const sent = await submit(moduleDir);
        expect(sent.ok, JSON.stringify(sent.steps)).toBe(true);
        const pushed = mkdtempSync(join(scratch, 'pushed-'));
        expect(await exportPushed(bareDir, pushed)).toMatch(/^[0-9a-f]{40}$/);
        const result = await gradeModule(mod, mod.title, pushed, new Date('2026-01-01T00:00:00Z'));
        expect(result.raw).toContain('Note finale : 100/100');
        expect(result.grade).toBe(100);
      }, 60_000);
    }
  }
});
