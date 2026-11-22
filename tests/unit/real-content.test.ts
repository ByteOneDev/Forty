import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EMPTY_PROGRESS, courseState } from '@shared/progress';
import { findMission, loadCatalog, toPublic } from '../../src/main/course/content';
import { runChecks } from '../../src/main/course/runner';

describe('the content shipped with Forty', () => {
  it('loads and starts with the Shell', async () => {
    const c = toPublic(await loadCatalog(resolve('content')));
    expect(c.courses.map((x) => x.id)).toEqual(['shell', 'c', 'git', 'python']);
    expect(courseState(c, EMPTY_PROGRESS, 'shell')).toBe('open');
    for (const id of ['c', 'git', 'python']) {
      expect(courseState(c, EMPTY_PROGRESS, id)).toBe('soon');
      expect(c.courses.find((x) => x.id === id)!.requires).toEqual(['shell']);
    }
    const shell00 = c.courses[0].modules[0];
    expect(shell00.id).toBe('shell00');
    expect(shell00.missions.reduce((s, m) => s + m.points, 0)).toBe(100);
  });
});

// Each starter mission can be passed: a model answer goes through its own tests.
const ANSWERS: Record<string, Record<string, string>> = {
  ex00: { z: 'Z\n' },
  ex01: { 'bonjour.sh': 'echo "Bonjour Forty"\n' },
};

describe('shell00 missions', () => {
  for (const [mission, files] of Object.entries(ANSWERS)) {
    it(`${mission} accepts a right answer and refuses an empty folder`, async () => {
      const c = await loadCatalog(resolve('content'));
      const m = findMission(c, { course: 'shell', module: 'shell00', mission })!;
      const dir = mkdtempSync(join(tmpdir(), 'forty-answer-'));
      expect((await runChecks(m.tests, dir)).ok).toBe(false);
      for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
      expect(await runChecks(m.tests, dir)).toMatchObject({ ok: true });
    });
  }
});
