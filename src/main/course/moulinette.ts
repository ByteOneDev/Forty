import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { CheckReport, MissionTest, ModuleFull, TraceEntry } from '@shared/course';
import { exactEntry } from './fs-exact';
import { runChecks } from './runner';

const WIDTH = 60;
const bar = (text: string) => {
  const head = `= ${text} `;
  return head + '='.repeat(Math.max(1, WIDTH - head.length));
};

type Run = (tests: MissionTest[], dir: string) => Promise<CheckReport>;

/**
 * Grades a module the piscine way: what was pushed only, all or nothing per exercise,
 * exact files, and nothing counts after the first failed exercise.
 */
export async function gradeModule(
  mod: ModuleFull, title: string, pushedDir: string, now: Date, run: Run = runChecks,
): Promise<{ grade: number; entries: TraceEntry[]; raw: string }> {
  const raw: string[] = [bar(`Moulinette Forty — ${title} — ${now.toISOString()}`)];
  const entries: TraceEntry[] = [];
  let stopped = false;
  let grade = 0;

  for (const m of mod.missions) {
    raw.push(bar(m.id));
    if (stopped) {
      raw.push('(pas corrigé)');
      entries.push({ mission: m.id, status: 'skipped', points: 0, simple: 'Pas corrigé : un exercice avant celui-ci est raté.' });
      continue;
    }
    const ko = (simple: string) => {
      stopped = true;
      raw.push('KO :(', simple);
      entries.push({ mission: m.id, status: 'ko', points: 0, simple });
    };

    raw.push(`$> ls ${m.id}`);
    if ((await exactEntry(pushedDir, m.id)).found !== 'exact') {
      raw.push(`ls: ${m.id}: No such file or directory`);
      ko(`Tu n'as pas rendu le dossier \`${m.id}\`.`);
      continue;
    }
    const dir = join(pushedDir, m.id);
    const names = (await readdir(dir)).sort();
    raw.push(...names);
    const missing = m.rendu.find((n) => !names.includes(n));
    if (missing) { ko(`Il manque \`${missing}\` dans \`${m.id}\`.`); continue; }
    const extra = names.find((n) => !m.rendu.includes(n));
    if (extra) {
      ko(`Il y a un fichier en trop dans \`${m.id}\` : \`${extra}\`. La Moulinette refuse les fichiers en trop.`);
      continue;
    }

    const report = await run(m.tests, dir);
    for (const item of report.items) {
      raw.push(`$> ${item.name}`, item.ok ? 'OK :D' : 'KO :(');
      if (!item.ok) {
        if (item.message) raw.push(item.message);
        if (item.detail) raw.push(item.detail);
      }
    }
    if (report.ok) {
      grade += m.points;
      entries.push({ mission: m.id, status: 'ok', points: m.points, simple: 'Bravo, tout est juste.' });
    } else {
      stopped = true;
      const first = report.items.find((i) => !i.ok);
      entries.push({ mission: m.id, status: 'ko', points: 0, simple: first?.message ?? 'Un test a échoué.' });
    }
  }
  raw.push(bar(`Note finale : ${grade}/100`));
  return { grade, entries, raw: raw.join('\n') + '\n' };
}
