import { describe, expect, it } from 'vitest';
import type { Catalog, MissionInfo, MoulinetteRun, Progress } from '@shared/course';
import {
  EMPTY_PROGRESS, bestGrade, cooldownLeftMs, courseState, missionState, moduleState, normalizeProgress,
} from '@shared/progress';

const mission = (id: string, points: number): MissionInfo => ({
  id, points, title: id, idea: '', example: { language: 'shell', lines: [] },
  steps: [], hints: ['', '', ''], rendu: ['z'], editorFile: null,
});
const CAT: Catalog = {
  courses: [
    { id: 'demo', title: 'Démo', summary: '', requires: [], glossary: {}, modules: [
      { id: 'demo00', title: 'Démo 00', missions: [mission('ex00', 50), mission('ex01', 50)] },
      { id: 'demo01', title: 'Démo 01', missions: [mission('ex00', 100)] },
    ] },
    { id: 'suite', title: 'Suite', summary: '', requires: ['demo'], glossary: {}, modules: [
      { id: 'suite00', title: 'Suite 00', missions: [mission('ex00', 100)] },
    ] },
    { id: 'later', title: 'Plus tard', summary: '', requires: [], glossary: {}, modules: [] },
  ],
};
const fresh = (): Progress => structuredClone(EMPTY_PROGRESS);
const d00 = { course: 'demo', module: 'demo00' };
const d01 = { course: 'demo', module: 'demo01' };
const run = (at: number, grade: number): MoulinetteRun => ({ at: new Date(at).toISOString(), grade, commit: 'c', entries: [], raw: '' });

describe('lock rules', () => {
  it('opens only the first steps on a fresh start', () => {
    const p = fresh();
    expect(courseState(CAT, p, 'demo')).toBe('open');
    expect(courseState(CAT, p, 'suite')).toBe('locked');
    expect(moduleState(CAT, p, d00)).toBe('open');
    expect(moduleState(CAT, p, d01)).toBe('locked');
    expect(missionState(CAT, p, { ...d00, mission: 'ex00' })).toBe('open');
    expect(missionState(CAT, p, { ...d00, mission: 'ex01' })).toBe('locked');
    expect(missionState(CAT, p, { ...d01, mission: 'ex00' })).toBe('locked');
  });

  it('opens the next mission when one is done', () => {
    const p = fresh();
    p.missions['demo/demo00/ex00'] = { done: true, hintsShown: 0, steps: [] };
    expect(missionState(CAT, p, { ...d00, mission: 'ex00' })).toBe('done');
    expect(missionState(CAT, p, { ...d00, mission: 'ex01' })).toBe('open');
  });

  it('opens the next module and every mission once validated', () => {
    const p = fresh();
    p.modules['demo/demo00'] = { runs: [], validated: true };
    expect(moduleState(CAT, p, d00)).toBe('done');
    expect(moduleState(CAT, p, d01)).toBe('open');
    expect(missionState(CAT, p, { ...d00, mission: 'ex01' })).toBe('open');
  });

  it('finishes a course and opens the courses that need it', () => {
    const p = fresh();
    p.modules['demo/demo00'] = { runs: [], validated: true };
    p.modules['demo/demo01'] = { runs: [], validated: true };
    expect(courseState(CAT, p, 'demo')).toBe('done');
    expect(courseState(CAT, p, 'suite')).toBe('open');
    expect(moduleState(CAT, p, { course: 'suite', module: 'suite00' })).toBe('open');
  });

  it('marks a course without modules as soon', () => {
    expect(courseState(CAT, fresh(), 'later')).toBe('soon');
  });
});

describe('cooldown and grades', () => {
  const T = Date.UTC(2026, 10, 22, 12, 0);
  it('counts the wait from the last run', () => {
    const p = fresh();
    expect(cooldownLeftMs(p, d00, 15, T)).toBe(0);
    p.modules['demo/demo00'] = { runs: [run(T - 3600_000, 10), run(T, 20)], validated: false };
    expect(cooldownLeftMs(p, d00, 15, T + 5 * 60_000)).toBe(600_000);
    expect(cooldownLeftMs(p, d00, 15, T + 20 * 60_000)).toBe(0);
    expect(cooldownLeftMs(p, d00, 0, T)).toBe(0);
  });

  it('gives the best grade', () => {
    const p = fresh();
    expect(bestGrade(p, d00)).toBeNull();
    p.modules['demo/demo00'] = { runs: [run(1, 20), run(2, 70), run(3, 40)], validated: true };
    expect(bestGrade(p, d00)).toBe(70);
  });
});

describe('normalizeProgress', () => {
  it('turns garbage into an empty progress', () => {
    expect(normalizeProgress('garbage')).toEqual(EMPTY_PROGRESS);
    expect(normalizeProgress(null)).toEqual(EMPTY_PROGRESS);
  });

  it('repairs broken entries', () => {
    const p = normalizeProgress({
      missions: { k: { done: 'yes', hintsShown: 9, steps: [1, 'x', 7] }, bad: 3 },
      modules: { m: { runs: [{ at: 'x' }, run(1, 50)], validated: 1 }, worse: [] },
    });
    expect(p.missions).toEqual({ k: { done: false, hintsShown: 3, steps: [1] } });
    expect(p.modules.m.validated).toBe(false);
    expect(p.modules.m.runs).toHaveLength(1);
    expect(p.modules.worse).toEqual({ runs: [], validated: false });
  });
});
