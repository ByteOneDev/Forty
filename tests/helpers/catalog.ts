import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadCatalog } from '../../src/main/course/content';

export const CONTENT = resolve('content');
export const ANSWERS = resolve('tests/fixtures/answers');

export const catalog = await loadCatalog(CONTENT);

/** Every mission of every course, with its address. */
export const allMissions = catalog.courses.flatMap((c) =>
  c.modules.flatMap((m) => m.missions.map((mission) => ({ course: c.id, module: m.id, mission, where: `${c.id}/${m.id}/${mission.id}` }))));

export const answerDir = (course: string, mod: string, mission: string) => join(ANSWERS, course, mod, mission);

export function wrongFolders(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).filter((n) => n.startsWith('wrong-')).sort() : [];
}

/**
 * Copies a fixture folder to a fresh tmp dir and, when it holds a make.sh, runs it there
 * (same safe env as the runner) then deletes it. Returns the built dir.
 */
export function build(src: string, scratch: string): string {
  const dest = mkdtempSync(join(scratch, 'built-'));
  cpSync(src, dest, { recursive: true, preserveTimestamps: true });
  if (existsSync(join(dest, 'make.sh'))) {
    execFileSync('/bin/bash', ['make.sh'], {
      cwd: dest, stdio: 'pipe',
      env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: dest, LANG: 'C', LC_ALL: 'C' },
    });
    rmSync(join(dest, 'make.sh'));
  }
  return dest;
}

export const makeScratch = () => mkdtempSync(join(tmpdir(), 'forty-answers-'));
