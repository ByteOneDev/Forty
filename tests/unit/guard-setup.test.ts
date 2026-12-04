import { mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createGuard, guardMode } from '../../src/main/guard/setup';

describe('guard setup', () => {
  it('automated runs never touch the real Mac', () => {
    const hidden = guardMode({}, true).test;
    expect(hidden).not.toBeNull();
    expect(realpathSync(hidden!).startsWith(realpathSync(tmpdir()))).toBe(true);
    expect(guardMode({ FORTY_GUARD_TEST_ROOT: '/x' }, false)).toEqual({ test: '/x' });
    expect(guardMode({ FORTY_GUARD_TEST_ROOT: '/x' }, true)).toEqual({ test: '/x' });
    expect(guardMode({}, false)).toEqual({ test: null });
  });

  it('creates a test guard that works', async () => {
    const root = mkdtempSync(join(tmpdir(), 'forty-gsetup-'));
    const guard = await createGuard({
      env: { FORTY_GUARD_TEST_ROOT: root }, hidden: false, contentRoot: resolve('content'),
      resourcesDir: resolve('resources/guard'), userData: mkdtempSync(join(tmpdir(), 'forty-data-')), pid: process.pid,
    });
    const st = await guard.status();
    expect(st).toMatchObject({ helper: 'missing', aiBlock: 'off', examUntil: null });
    expect(st.services).toContain('ChatGPT');
    expect((await guard.enable()).ok).toBe(true);
    expect(readFileSync(join(root, 'etc', 'hosts'), 'utf8')).toContain('0.0.0.0 chatgpt.com');
  });

  it('never uses Touch ID in test mode', async () => {
    const root = mkdtempSync(join(tmpdir(), 'forty-gsetup-'));
    let asked = 0;
    const guard = await createGuard({
      env: { FORTY_GUARD_TEST_ROOT: root }, hidden: false, contentRoot: resolve('content'),
      resourcesDir: resolve('resources/guard'), userData: mkdtempSync(join(tmpdir(), 'forty-data-')), pid: process.pid,
      verifyUser: async () => { asked++; return true; },
    });
    await guard.enable();
    expect((await guard.disable()).ok).toBe(true);
    expect(asked).toBe(0);
  });
});
