import { vi } from 'vitest';
import type { Catalog, CourseInfo, MissionInfo, MoulinetteRun, Progress } from '@shared/course';
import { EMPTY_PROGRESS } from '@shared/progress';
import type { FortyApi } from '@shared/types';

// Renderer tests cannot use the Node loader: read the same fixture files through Vite.
const FILES = import.meta.glob('../../fixtures/content/**/*.json', { eager: true, import: 'default' }) as Record<string, any>;
const file = (rel: string) => FILES[`../../fixtures/content/${rel}`];

/** The public catalog of tests/fixtures/content (same result as toPublic(loadCatalog(...))). */
export async function fixtureCatalog(): Promise<Catalog> {
  const courses: CourseInfo[] = (file('courses.json') as string[]).map((id) => {
    const c = file(`${id}/course.json`);
    return {
      id, title: c.title, summary: c.summary, requires: c.requires, glossary: file(`${id}/glossary.json`),
      modules: (c.modules as string[]).map((mid) => {
        const m = file(`${id}/${mid}/module.json`);
        return {
          id: mid, title: m.title,
          missions: (m.missions as { id: string; points: number }[]).map(({ id: xid, points }): MissionInfo => {
            const { tests: _t, ...info } = file(`${id}/${mid}/${xid}/mission.json`);
            return { id: xid, points, ...info };
          }),
        };
      }),
    };
  });
  return { courses };
}

export const emptyProgress = (): Progress => structuredClone(EMPTY_PROGRESS);

export const run = (at: number, grade: number): MoulinetteRun => ({
  at: new Date(at).toISOString(), grade, commit: 'abc', raw: '= Note finale =', entries: [],
});

/** A fake window.forty.course; each method can be overridden. */
export function stubCourse(catalog: Catalog | Error, progress: Progress, extra: Partial<FortyApi['course']> = {}) {
  const course: FortyApi['course'] = {
    catalog: vi.fn(async () => { if (catalog instanceof Error) throw catalog; return catalog; }),
    progress: vi.fn(async () => progress),
    open: vi.fn(async (r) => ({ dir: `${r.course}/${r.module}/${r.mission}` })),
    setSteps: vi.fn(async () => {}),
    revealHint: vi.fn(async () => 1),
    verify: vi.fn(async () => ({ ok: true, items: [] })),
    submit: vi.fn(async () => ({ ok: true, message: "C'est rendu ✓", steps: [] })),
    moulinette: vi.fn(async () => ({ status: 'nothing' as const })),
    ...extra,
  };
  (window as unknown as { forty: FortyApi }).forty = { course } as unknown as FortyApi;
  return course;
}
