import type { MissionFull } from '../../src/shared/course';

const len = (s: string) => [...s].length;

/** Text rules for one mission. `answer` = trimmed non-empty lines of the model answer (make.sh included). */
export function lintMission(
  m: Pick<MissionFull, 'title' | 'idea' | 'example' | 'steps' | 'hints'>, answer: Set<string>, where: string,
): string[] {
  const bad: string[] = [];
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
  const h3 = (m.hints[2] ?? '').trim();
  if (answer.has(h3) || answer.has(h3.replace(/^`+|`+$/g, ''))) no('hint 3 is identical to a line of the model answer');
  for (const [, span] of h3.matchAll(/`([^`]+)`/g)) {
    if (answer.has(span.trim())) no(`hint 3 quotes the answer: \`${span.trim()}\``);
  }
  return bad;
}

export function lintGlossary(courseId: string, glossary: Record<string, string>): string[] {
  return Object.entries(glossary)
    .filter(([, def]) => len(def) > 160)
    .map(([word, def]) => `${courseId}/glossary: « ${word} » too long (${len(def)} > 160)`);
}
