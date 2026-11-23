import { spawn } from 'node:child_process';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SubmitResult, SubmitStep } from '@shared/course';
import { SAFE_GIT_FLAGS, gitEnv, runGit } from './git';

const exists = (p: string) => access(p).then(() => true, () => false);

/** Module folder = the student's working repo; its origin is a bare repo (the « vogsphere »). Idempotent. */
export async function ensureModuleRepo(moduleDir: string, bareDir: string): Promise<void> {
  await mkdir(moduleDir, { recursive: true });
  await mkdir(bareDir, { recursive: true });
  if (!(await exists(join(bareDir, 'HEAD')))) {
    await must(runGit(bareDir, ['init', '--bare', '.']));
  }
  // The push runs hooks inside the bare repo, where -c flags do not reach: turn them off there.
  await must(runGit(bareDir, ['--git-dir', bareDir, 'config', 'core.hooksPath', '/dev/null']));
  if (!(await exists(join(moduleDir, '.git')))) {
    await must(runGit(moduleDir, ['init', '.']));
    await must(runGit(moduleDir, ['symbolic-ref', 'HEAD', 'refs/heads/main']));
  }
  // Checked every time, so a half-made repo is repaired.
  // A practice repo: a neutral name, never the student's real one.
  for (const [key, value] of [['user.name', 'Moi'], ['user.email', 'moi@forty.local']]) {
    if ((await runGit(moduleDir, ['config', '--local', key])).code !== 0) {
      await must(runGit(moduleDir, ['config', '--local', key, value]));
    }
  }
  if ((await runGit(moduleDir, ['remote', 'get-url', 'origin'])).code !== 0) {
    await must(runGit(moduleDir, ['remote', 'add', 'origin', bareDir]));
  }
  const ignore = join(moduleDir, '.gitignore');
  // Keep the student's own lines; add what is missing.
  const current = (await exists(ignore)) ? await readFile(ignore, 'utf8') : '';
  const lines = current.split('\n');
  const missing = ['.DS_Store', 'fournis/'].filter((l) => !lines.includes(l));
  if (missing.length > 0) {
    const head = current === '' || current.endsWith('\n') ? current : `${current}\n`;
    await writeFile(ignore, `${head}${missing.join('\n')}\n`, 'utf8');
  }
}

async function must(p: ReturnType<typeof runGit>): Promise<void> {
  const r = await p;
  if (r.code !== 0) throw new Error(r.stderr.trim() || 'git a échoué');
}

const STEPS: { command: string; args: string[]; explain: string }[] = [
  { command: 'git add -A', args: ['add', '-A'], explain: "On met tous tes fichiers dans l'enveloppe du rendu." },
  {
    command: 'git commit -m "rendu"', args: ['commit', '-m', 'rendu'],
    explain: "On ferme l'enveloppe : c'est une photo de ton travail, avec la date.",
  },
  { command: 'git push origin main', args: ['push', 'origin', 'main'], explain: "On envoie l'enveloppe à la Moulinette." },
];

export async function submit(moduleDir: string): Promise<SubmitResult> {
  const steps: SubmitStep[] = [];
  // macOS disks ignore letter case, so Git would keep `Z` after a rename to `z`:
  // forget the old list of files and let `git add -A` read the real names again.
  await runGit(moduleDir, ['rm', '-r', '-q', '--cached', '--ignore-unmatch', '.']);
  for (const s of STEPS) {
    const r = await runGit(moduleDir, s.args);
    const output = `${r.stdout}${r.stderr}`.trim();
    const nothingNew = s.args[0] === 'commit' && r.code !== 0 && /nothing to commit|nothing added to commit/.test(output);
    const ok = r.code === 0 || nothingNew;
    steps.push({ command: s.command, explain: s.explain, ok, output: nothingNew ? 'Rien de nouveau depuis ton dernier rendu.' : output });
    if (!ok) return { ok: false, message: "Le rendu n'a pas marché. Regarde l'étape en rouge.", steps };
  }
  return { ok: true, message: "C'est rendu ✓", steps };
}

export async function pushedCommit(bareDir: string): Promise<string | null> {
  const r = await runGit(bareDir, ['--git-dir', bareDir, 'rev-parse', '--verify', '--quiet', 'refs/heads/main']);
  return r.code === 0 ? r.stdout.trim() : null;
}

/** Writes the pushed files (not the local edits) into destDir. */
export async function exportPushed(bareDir: string, destDir: string): Promise<string | null> {
  const commit = await pushedCommit(bareDir);
  if (!commit) return null;
  await mkdir(destDir, { recursive: true });
  const git = spawn('git', [...SAFE_GIT_FLAGS, '--git-dir', bareDir, 'archive', commit], { env: gitEnv() });
  const tar = spawn('tar', ['-x', '-C', destDir]);
  git.stdout.pipe(tar.stdin);
  const closed = (p: typeof git) => new Promise<number | null>((resolve) => {
    p.on('error', () => resolve(-1));
    p.on('close', resolve);
  });
  const [gitCode, tarCode] = await Promise.all([closed(git), closed(tar)]);
  if (gitCode !== 0 || tarCode !== 0) throw new Error('Impossible de lire le rendu.');
  return commit;
}
