import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allMissions, answerDir, catalog } from '../helpers/catalog';

/** Text files of a folder (recursively), skipping make.sh. */
function answerLines(dir: string): Set<string> {
  const lines = new Set<string>();
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      if (name === 'make.sh') continue;
      const buf = readFileSync(p);
      if (buf.includes(0)) continue;
      for (const l of buf.toString('utf8').split('\n')) if (l.trim()) lines.add(l.trim());
    }
  };
  if (existsSync(dir)) walk(dir);
  return lines;
}

const len = (s: string) => [...s].length;

describe('course texts', () => {
  it('follow the mission text rules', () => {
    const bad: string[] = [];
    for (const { course, module, mission: m, where } of allMissions) {
      const no = (rule: string) => bad.push(`${where}: ${rule}`);
      if (len(m.title) > 40) no(`title too long (${len(m.title)} > 40)`);
      if (len(m.idea) > 140) no(`idea too long (${len(m.idea)} > 140)`);
      if (!/[.!?]$/.test(m.idea.trim())) no('idea must end with . ! or ?');
      if (/[.!?] +[A-ZÀ-Ý]/.test(m.idea)) no('idea must be one sentence');
      const lines = m.example.lines;
      if (lines.length < 1 || lines.length > 4) no(`example needs 1-4 lines (has ${lines.length})`);
      lines.forEach((l, i) => { if (len(l.explain) > 200) no(`example line ${i + 1} explain too long (${len(l.explain)} > 200)`); });
      if (m.steps.length < 3 || m.steps.length > 5) no(`needs 3-5 steps (has ${m.steps.length})`);
      m.steps.forEach((s, i) => { if (len(s) > 120) no(`step ${i + 1} too long (${len(s)} > 120)`); });
      if (m.hints.length !== 3) no(`needs exactly 3 hints (has ${m.hints.length})`);
      m.hints.forEach((h, i) => { if (len(h) > 200) no(`hint ${i + 1} too long (${len(h)} > 200)`); });
      const known = answerLines(join(answerDir(course, module, m.id), 'answer'));
      const h3 = (m.hints[2] ?? '').trim();
      if (known.has(h3) || known.has(h3.replace(/^`+|`+$/g, ''))) no('hint 3 is identical to a line of the model answer');
    }
    for (const c of catalog.courses) {
      for (const [word, def] of Object.entries(c.glossary)) {
        if (len(def) > 160) bad.push(`${c.id}/glossary: « ${word} » too long (${len(def)} > 160)`);
      }
    }
    expect(bad).toEqual([]);
  });
});
