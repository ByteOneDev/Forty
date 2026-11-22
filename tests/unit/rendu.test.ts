import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gitInstalled } from '../../src/main/course/git';
import { ensureModuleRepo, exportPushed, pushedCommit, submit } from '../../src/main/course/rendu';

const tmp = () => mkdtempSync(join(tmpdir(), 'forty-git-'));
const saved = process.env.GIT_CONFIG_GLOBAL;
let globalFile = '';

beforeEach(() => {
  // Never read the real ~/.gitconfig: each test gets its own global config.
  globalFile = join(tmp(), 'gitconfig');
  writeFileSync(globalFile, '');
  process.env.GIT_CONFIG_GLOBAL = globalFile;
});
afterEach(() => {
  if (saved === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = saved;
});

function setup() {
  const root = tmp();
  const moduleDir = join(root, 'shell', 'shell00');
  const bareDir = join(root, 'vogsphere', 'shell', 'shell00.git');
  return { moduleDir, bareDir };
}

describe('git', () => {
  it('is installed on this Mac', async () => {
    expect(await gitInstalled()).toBe(true);
  });
});

describe('rendu', () => {
  it('creates the repos once, on main, ignoring .DS_Store', async () => {
    const { moduleDir, bareDir } = setup();
    await ensureModuleRepo(moduleDir, bareDir);
    await ensureModuleRepo(moduleDir, bareDir);
    expect(readFileSync(join(moduleDir, '.gitignore'), 'utf8')).toContain('.DS_Store');
    expect(execFileSync('git', ['-C', moduleDir, 'symbolic-ref', '--short', 'HEAD']).toString().trim()).toBe('main');
    expect(execFileSync('git', ['-C', moduleDir, 'remote', 'get-url', 'origin']).toString().trim()).toBe(bareDir);
  });

  it('hands in the work in 3 explained steps', async () => {
    const { moduleDir, bareDir } = setup();
    await ensureModuleRepo(moduleDir, bareDir);
    mkdirSync(join(moduleDir, 'ex00'));
    writeFileSync(join(moduleDir, 'ex00', 'z'), 'Z\n');
    const r = await submit(moduleDir);
    expect(r.ok).toBe(true);
    expect(r.message).toBe("C'est rendu ✓");
    expect(r.steps.map((s) => s.command)).toEqual(['git add -A', 'git commit -m "rendu"', 'git push origin main']);
    expect(r.steps.every((s) => s.ok && s.explain.length > 0)).toBe(true);
    expect(await pushedCommit(bareDir)).toMatch(/^[0-9a-f]{40}$/);
  });

  it('says when there is nothing new', async () => {
    const { moduleDir, bareDir } = setup();
    await ensureModuleRepo(moduleDir, bareDir);
    await submit(moduleDir);
    const r = await submit(moduleDir);
    expect(r.ok).toBe(true);
    expect(r.steps[1].output).toBe('Rien de nouveau depuis ton dernier rendu.');
  });

  it('exports only what was pushed', async () => {
    const { moduleDir, bareDir } = setup();
    await ensureModuleRepo(moduleDir, bareDir);
    mkdirSync(join(moduleDir, 'ex00'));
    writeFileSync(join(moduleDir, 'ex00', 'z'), 'Z\n');
    writeFileSync(join(moduleDir, 'ex00', '.DS_Store'), 'finder');
    await submit(moduleDir);
    writeFileSync(join(moduleDir, 'ex00', 'z'), 'changed later\n');
    const dest = tmp();
    const commit = await exportPushed(bareDir, dest);
    expect(commit).toBe(await pushedCommit(bareDir));
    expect(readFileSync(join(dest, 'ex00', 'z'), 'utf8')).toBe('Z\n');
    expect(existsSync(join(dest, 'ex00', '.DS_Store'))).toBe(false);
  });

  it('knows when nothing was pushed', async () => {
    const { moduleDir, bareDir } = setup();
    await ensureModuleRepo(moduleDir, bareDir);
    expect(await pushedCommit(bareDir)).toBeNull();
    expect(await exportPushed(bareDir, tmp())).toBeNull();
  });

  it('works with a hostile global Git config', async () => {
    const hooks = tmp();
    writeFileSync(join(hooks, 'pre-commit'), '#!/bin/sh\nexit 1\n');
    chmodSync(join(hooks, 'pre-commit'), 0o755);
    writeFileSync(globalFile, `[commit]\n\tgpgsign = true\n[core]\n\thooksPath = ${hooks}\n[init]\n\tdefaultBranch = master\n`);
    const { moduleDir, bareDir } = setup();
    await ensureModuleRepo(moduleDir, bareDir);
    mkdirSync(join(moduleDir, 'ex00'));
    writeFileSync(join(moduleDir, 'ex00', 'z'), 'Z\n');
    const r = await submit(moduleDir);
    expect(r.steps.map((s) => s.output).join('\n')).not.toContain('fatal');
    expect(r.ok).toBe(true);
    expect(await pushedCommit(bareDir)).toMatch(/^[0-9a-f]{40}$/);
  });
});
