import type {
  Catalog, MissionProgress, MissionRef, ModuleProgress, ModuleRef, MoulinetteRun, Progress, TraceEntry,
} from './course';
import { missionKey, moduleKey } from './course';

export const EMPTY_PROGRESS: Progress = { version: 1, missions: {}, modules: {} };

export type State = 'soon' | 'locked' | 'open' | 'done';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function normEntry(raw: unknown): TraceEntry | null {
  if (!isObj(raw)) return null;
  const { mission, status, points, simple } = raw;
  if (typeof mission !== 'string' || typeof simple !== 'string' || typeof points !== 'number') return null;
  if (status !== 'ok' && status !== 'ko' && status !== 'skipped') return null;
  return { mission, status, points, simple };
}

function normRun(raw: unknown): MoulinetteRun | null {
  if (!isObj(raw)) return null;
  const { at, grade, commit, entries, raw: text } = raw;
  if (typeof at !== 'string' || !Number.isFinite(Date.parse(at))) return null;
  if (typeof grade !== 'number' || !Number.isFinite(grade) || typeof commit !== 'string' || typeof text !== 'string') return null;
  if (!Array.isArray(entries)) return null;
  return { at, grade, commit, raw: text, entries: entries.map(normEntry).filter((e): e is TraceEntry => !!e) };
}

function normMission(raw: Record<string, unknown>): MissionProgress {
  const hints = typeof raw.hintsShown === 'number' && Number.isFinite(raw.hintsShown) ? raw.hintsShown : 0;
  const steps = Array.isArray(raw.steps)
    ? raw.steps.filter((s): s is number => Number.isInteger(s) && (s as number) >= 0 && (s as number) <= 4)
    : [];
  return { done: raw.done === true, hintsShown: Math.min(3, Math.max(0, Math.floor(hints))), steps };
}

function normModule(raw: unknown): ModuleProgress {
  const r = isObj(raw) ? raw : {};
  const runs = Array.isArray(r.runs) ? r.runs.map(normRun).filter((x): x is MoulinetteRun => !!x) : [];
  return { runs, validated: r.validated === true };
}

/** Turns anything (missing, broken or old file) into a valid progress. */
export function normalizeProgress(raw: unknown): Progress {
  const r = isObj(raw) ? raw : {};
  const missions: Record<string, MissionProgress> = {};
  if (isObj(r.missions)) {
    for (const [k, v] of Object.entries(r.missions)) if (isObj(v)) missions[k] = normMission(v);
  }
  const modules: Record<string, ModuleProgress> = {};
  if (isObj(r.modules)) {
    for (const [k, v] of Object.entries(r.modules)) modules[k] = normModule(v);
  }
  return { version: 1, missions, modules };
}

const validated = (p: Progress, course: string, module: string) => p.modules[moduleKey({ course, module })]?.validated === true;

export function courseState(c: Catalog, p: Progress, courseId: string): State {
  const course = c.courses.find((x) => x.id === courseId);
  if (!course) return 'locked';
  if (course.modules.length === 0) return 'soon';
  if (course.modules.every((m) => validated(p, course.id, m.id))) return 'done';
  const ready = course.requires.every((r) => courseState(c, p, r) === 'done');
  return ready ? 'open' : 'locked';
}

export function moduleState(c: Catalog, p: Progress, r: ModuleRef): Exclude<State, 'soon'> {
  const course = c.courses.find((x) => x.id === r.course);
  const index = course?.modules.findIndex((m) => m.id === r.module) ?? -1;
  if (!course || index < 0) return 'locked';
  if (validated(p, r.course, r.module)) return 'done';
  if (courseState(c, p, r.course) === 'locked') return 'locked';
  if (index > 0 && !validated(p, r.course, course.modules[index - 1].id)) return 'locked';
  return 'open';
}

export function missionState(c: Catalog, p: Progress, r: MissionRef): Exclude<State, 'soon'> {
  const mod = c.courses.find((x) => x.id === r.course)?.modules.find((m) => m.id === r.module);
  const index = mod?.missions.findIndex((m) => m.id === r.mission) ?? -1;
  if (!mod || index < 0) return 'locked';
  const ms = moduleState(c, p, r);
  if (ms === 'locked') return 'locked';
  if (p.missions[missionKey(r)]?.done) return 'done';
  if (ms === 'done' || index === 0) return 'open';
  const prev = { ...r, mission: mod.missions[index - 1].id };
  return p.missions[missionKey(prev)]?.done ? 'open' : 'locked';
}

/** Milliseconds left before the Moulinette may run again on this module. */
export function cooldownLeftMs(p: Progress, r: ModuleRef, cooldownMin: number, now: number): number {
  const runs = p.modules[moduleKey(r)]?.runs ?? [];
  const last = runs[runs.length - 1];
  if (!last || cooldownMin <= 0) return 0;
  return Math.max(0, Date.parse(last.at) + cooldownMin * 60_000 - now);
}

export function bestGrade(p: Progress, r: ModuleRef): number | null {
  const runs = p.modules[moduleKey(r)]?.runs ?? [];
  return runs.length ? Math.max(...runs.map((x) => x.grade)) : null;
}
