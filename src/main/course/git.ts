import { execFile } from 'node:child_process';

export interface ExecResult { code: number; stdout: string; stderr: string }

/** Runs a program; never rejects on a non-zero exit. */
export function run(cmd: string, args: string[], opts: { cwd?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}): Promise<ExecResult> {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd: opts.cwd, env: opts.env ?? process.env, timeout: opts.timeoutMs ?? 20000, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const code = err ? (typeof (err as NodeJS.ErrnoException & { code?: unknown }).code === 'number' ? (err as any).code : 1) : 0;
        resolve({ code, stdout: String(stdout), stderr: String(stderr || (err && !stdout ? err.message : '')) });
      });
  });
}

// The student's own Git settings must not break a hand-in: signing, hooks, branch name,
// line endings (would turn Z\n into Z\r\n) and a global ignore list (could skip *.sh).
export const SAFE_GIT_FLAGS = [
  '-c', 'commit.gpgsign=false', '-c', 'push.gpgSign=false', '-c', 'core.hooksPath=/dev/null',
  '-c', 'init.defaultBranch=main', '-c', 'core.autocrlf=false', '-c', 'core.eol=lf',
  '-c', 'core.excludesFile=/dev/null',
];

export function gitEnv(): NodeJS.ProcessEnv {
  return { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' };
}

export function runGit(cwd: string, args: string[], timeoutMs = 20000): Promise<ExecResult> {
  return run('git', [...SAFE_GIT_FLAGS, ...args], { cwd, timeoutMs, env: gitEnv() });
}

/**
 * True when Git can run. Without the Command Line Tools, /usr/bin/git is only a shim
 * that opens a macOS install dialog, so it is never called to find out.
 */
export async function gitInstalled(): Promise<boolean> {
  if ((await run('xcode-select', ['-p'])).code === 0) return true;
  const r = await run('/bin/sh', ['-c', 'command -v git']);
  const path = r.stdout.trim();
  return r.code === 0 && path !== '' && path !== '/usr/bin/git';
}
