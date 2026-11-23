import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allMissions, answerDir, catalog } from '../helpers/catalog';
import { lintGlossary, lintMission } from '../helpers/lint';

/** Trimmed non-empty lines of every text file of a folder (recursively), make.sh included. */
function answerLines(dir: string): Set<string> {
  const lines = new Set<string>();
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      const buf = readFileSync(p);
      if (buf.includes(0)) continue;
      for (const l of buf.toString('utf8').split('\n')) if (l.trim()) lines.add(l.trim());
    }
  };
  if (existsSync(dir)) walk(dir);
  return lines;
}

describe('course texts', () => {
  it('follow the mission text rules', () => {
    const bad: string[] = [];
    for (const { course, module, mission: m, where } of allMissions) {
      bad.push(...lintMission(m, answerLines(join(answerDir(course, module, m.id), 'answer')), where));
    }
    for (const c of catalog.courses) bad.push(...lintGlossary(c.id, c.glossary));
    expect(bad).toEqual([]);
  });
});

describe('the lint itself', () => {
  const W = 'c/m/ex';
  const good = {
    title: 'Un titre',
    idea: 'Une idée simple comme une feuille.',
    example: { language: 'shell', lines: [{ code: 'x', explain: 'ok' }] },
    steps: ['a', 'b', 'c'],
    hints: ['un', 'deux', 'trois'],
  };
  const lint = (patch: Record<string, unknown>, answer: string[] = []) =>
    lintMission({ ...good, ...patch } as any, new Set(answer), W);
  const lines = (n: number) => Array.from({ length: n }, () => ({ code: 'x', explain: 'ok' }));

  it('accepts a good mission', () => expect(lint({})).toEqual([]));
  it('title too long', () => expect(lint({ title: 'x'.repeat(41) })).toEqual([`${W}: title too long (41 > 40)`]));
  it('idea with two sentences', () =>
    expect(lint({ idea: 'Une phrase. Une autre phrase.' })).toEqual([`${W}: idea must be one sentence`]));
  it('idea without end punctuation', () =>
    expect(lint({ idea: 'Une idée sans point' })).toEqual([`${W}: idea must end with . ! or ?`]));
  it('idea too long', () =>
    expect(lint({ idea: 'x'.repeat(140) + '.' })).toEqual([`${W}: idea too long (141 > 140)`]));
  it('example with 0 lines', () =>
    expect(lint({ example: { language: 'shell', lines: [] } })).toEqual([`${W}: example needs 1-4 lines (has 0)`]));
  it('example with 5 lines', () =>
    expect(lint({ example: { language: 'shell', lines: lines(5) } })).toEqual([`${W}: example needs 1-4 lines (has 5)`]));
  it('explain too long', () =>
    expect(lint({ example: { language: 'shell', lines: [{ code: 'x', explain: 'x'.repeat(201) }] } }))
      .toEqual([`${W}: example line 1 explain too long (201 > 200)`]));
  it('too few and too many steps', () => {
    expect(lint({ steps: ['a', 'b'] })).toEqual([`${W}: needs 3-5 steps (has 2)`]);
    expect(lint({ steps: ['a', 'b', 'c', 'd', 'e', 'f'] })).toEqual([`${W}: needs 3-5 steps (has 6)`]);
  });
  it('step too long', () =>
    expect(lint({ steps: ['a', 'x'.repeat(121), 'c'] })).toEqual([`${W}: step 2 too long (121 > 120)`]));
  it('wrong hint count', () =>
    expect(lint({ hints: ['un', 'deux'] })).toContain(`${W}: needs exactly 3 hints (has 2)`));
  it('hint too long', () =>
    expect(lint({ hints: ['un', 'x'.repeat(201), 'trois'] })).toEqual([`${W}: hint 2 too long (201 > 200)`]));
  it('hint 3 equal to an answer line', () =>
    expect(lint({ hints: ['un', 'deux', 'echo "Z" > z'] }, ['echo "Z" > z']))
      .toEqual([`${W}: hint 3 is identical to a line of the model answer`]));
  it('hint 3 quoting an answer line in a code span (make.sh line)', () =>
    expect(lint({ hints: ['un', 'deux', 'Essaie `tar -cf a.tar z` ici.'] }, ['tar -cf a.tar z']))
      .toEqual([`${W}: hint 3 quotes the answer: \`tar -cf a.tar z\``]));
  it('hint 3 with a similar example passes', () =>
    expect(lint({ hints: ['un', 'deux', 'Par exemple `echo "A" > a`.'] }, ['echo "Z" > z'])).toEqual([]));
  it('glossary definition too long', () =>
    expect(lintGlossary('shell', { mot: 'x'.repeat(161), ok: 'court' })).toEqual(['shell/glossary: « mot » too long (161 > 160)']));
});
