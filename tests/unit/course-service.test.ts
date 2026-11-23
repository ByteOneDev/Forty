import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { CatalogFull } from '@shared/course';
import { loadCatalog } from '../../src/main/course/content';
import { loadProgress } from '../../src/main/course/progress-store';
import { CourseService } from '../../src/main/course/service';

const tmp = () => mkdtempSync(join(tmpdir(), 'forty-svc-'));
const EX00 = { course: 'demo', module: 'demo00', mission: 'ex00' };
const EX01 = { ...EX00, mission: 'ex01' };
const D00 = { course: 'demo', module: 'demo00' };
const T0 = Date.UTC(2026, 10, 22, 12, 0);

let catalog: CatalogFull;
beforeAll(async () => { catalog = await loadCatalog(resolve('tests/fixtures/content')); });

const savedGit = process.env.GIT_CONFIG_GLOBAL;
beforeEach(() => {
  const g = join(tmp(), 'gitconfig');
  writeFileSync(g, '');
  process.env.GIT_CONFIG_GLOBAL = g;
});
afterEach(() => {
  if (savedGit === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = savedGit;
});

function setup(git = true) {
  const root = tmp();
  const data = tmp();
  let now = T0;
  const svc = new CourseService({
    catalog, root, vogsphere: join(data, 'vogsphere'), progressFile: join(data, 'progress.json'),
    now: () => now, cooldownMin: async () => 15,
    git: { installed: async () => git },
  });
  return { svc, root, data, setNow: (t: number) => { now = t; } };
}

describe('CourseService', () => {
  it('opens a mission folder inside a module repo', async () => {
    const { svc, root, data } = setup();
    expect(await svc.open(EX00)).toEqual({ dir: 'demo/demo00/ex00' });
    expect(existsSync(join(root, 'demo/demo00/ex00'))).toBe(true);
    expect(existsSync(join(root, 'demo/demo00/.git'))).toBe(true);
    expect(existsSync(join(data, 'vogsphere/demo/demo00.git/HEAD'))).toBe(true);
  });

  it('opens the same mission twice at once', async () => {
    const { svc } = setup();
    const both = await Promise.all([svc.open(EX00), svc.open(EX00), svc.open(EX00)]);
    expect(both.map((x) => x.dir)).toEqual(['demo/demo00/ex00', 'demo/demo00/ex00', 'demo/demo00/ex00']);
  });

  it('still opens a mission when Git fails', async () => {
    const { svc, root } = setup();
    mkdirSync(join(root, 'demo/demo00'), { recursive: true });
    writeFileSync(join(root, 'demo/demo00/.git'), 'not a repo');
    expect(await svc.open(EX00)).toEqual({ dir: 'demo/demo00/ex00' });
  });

  it('refuses locked missions and unknown refs', async () => {
    const { svc } = setup();
    await expect(svc.open(EX01)).rejects.toThrow("C'est encore fermé.");
    await expect(svc.open({ course: 'demo', module: '..', mission: 'ex00' })).rejects.toThrow('Mission inconnue.');
    await expect(svc.open({ course: 'demo', module: 'demo00', mission: '../../etc' })).rejects.toThrow('Mission inconnue.');
    await expect(svc.submit({ course: 'demo', module: 'nope' })).rejects.toThrow('Module inconnu.');
    await expect(svc.submit({ course: 'demo', module: 'demo01' })).rejects.toThrow("C'est encore fermé.");
  });

  it('marks a mission done when Vérifier passes, which opens the next one', async () => {
    const { svc, root } = setup();
    await svc.open(EX00);
    expect((await svc.verify(EX00)).ok).toBe(false);
    writeFileSync(join(root, 'demo/demo00/ex00/z'), 'Z\n');
    expect((await svc.verify(EX00)).ok).toBe(true);
    expect((await svc.progress()).missions['demo/demo00/ex00'].done).toBe(true);
    expect(await svc.open(EX01)).toEqual({ dir: 'demo/demo00/ex01' });
  });

  it('reveals at most 3 hints', async () => {
    const { svc } = setup();
    const seen = [];
    for (let i = 0; i < 4; i++) seen.push(await svc.revealHint(EX00));
    expect(seen).toEqual([1, 2, 3, 3]);
  });

  it('keeps both of two writes made at once', async () => {
    const { svc, data } = setup();
    await Promise.all([svc.setSteps(EX00, [0, 1]), svc.revealHint(EX00)]);
    const p = await loadProgress(join(data, 'progress.json'));
    expect(p.missions['demo/demo00/ex00']).toEqual({ done: false, hintsShown: 1, steps: [0, 1] });
  });

  it('hands in, grades, validates and then waits', async () => {
    const { svc, root, setNow } = setup();
    await svc.open(EX00);
    expect(await svc.moulinette(D00)).toEqual({ status: 'nothing' });
    writeFileSync(join(root, 'demo/demo00/ex00/z'), 'Z\n');
    expect((await svc.submit(D00)).ok).toBe(true);
    const first = await svc.moulinette(D00);
    expect(first.status).toBe('done');
    if (first.status !== 'done') return;
    expect(first.run.grade).toBe(50);
    expect(first.validated).toBe(true);
    expect(first.run.at).toBe(new Date(T0).toISOString());
    const p = await svc.progress();
    expect(p.modules['demo/demo00'].validated).toBe(true);
    expect(p.modules['demo/demo00'].runs).toHaveLength(1);

    setNow(T0 + 5 * 60_000);
    expect(await svc.moulinette(D00)).toEqual({ status: 'cooldown', waitMin: 10 });
    setNow(T0 + 16 * 60_000);
    expect((await svc.moulinette(D00)).status).toBe('done');
  });

  it('writes given files once, outside the mission folder and the hand-in', async () => {
    const { svc, root, data } = setup();
    await svc.open(EX00);
    const given = join(root, 'demo/demo00/fournis/ex00/a.txt');
    expect(readFileSync(given, 'utf8')).toBe('A\n');
    expect(existsSync(join(root, 'demo/demo00/ex00/a.txt'))).toBe(false);
    writeFileSync(given, 'edited\n');
    await svc.open(EX00);
    expect(readFileSync(given, 'utf8')).toBe('edited\n');

    writeFileSync(join(root, 'demo/demo00/ex00/z'), 'Z\n');
    expect((await svc.submit(D00)).ok).toBe(true);
    const first = await svc.moulinette(D00);
    expect(first.status === 'done' && first.run.grade).toBe(50);
    const dest = mkdtempSync(join(tmpdir(), 'forty-export-'));
    const { exportPushed } = await import('../../src/main/course/rendu');
    await exportPushed(join(data, 'vogsphere/demo/demo00.git'), dest);
    expect(readdirSync(dest)).not.toContain('fournis');
    expect(readdirSync(dest)).toContain('ex00');
  });

  it('says when Git is missing', async () => {
    const { svc } = setup(false);
    await svc.open(EX00);
    const r = await svc.submit(D00);
    expect(r).toEqual({
      ok: false, steps: [],
      message: "Git n'est pas encore installé sur ton Mac. Dans le terminal, tape : xcode-select --install",
    });
    expect(await svc.moulinette(D00)).toEqual({ status: 'no-git' });
  });
});
