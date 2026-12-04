import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hostsListText } from '../../src/main/guard/blocklist';
import { blockState } from '../../src/main/guard/hosts';
import {
  CancelledError, GuardError, NeedsPasswordError, SYSTEM_PATHS, adminShell, appleScriptString, checkUser,
  osascriptError, shQuote, sudoError, sudoersRule,
} from '../../src/main/guard/privileged';
import { makeTestGuard } from '../../src/main/guard/test-mode';

const tmp = () => mkdtempSync(join(tmpdir(), 'forty-priv-'));
const RULE_M = 'matthieu ALL=(root) NOPASSWD: /Library/PrivilegedHelperTools/forty-guard block, '
  + '/Library/PrivilegedHelperTools/forty-guard unblock, '
  + '/Library/PrivilegedHelperTools/forty-guard exam-start *, /Library/PrivilegedHelperTools/forty-guard exam-stop';

describe('quoting', () => {
  it('quotes for the shell', () => {
    expect(shQuote("it's")).toBe(`'it'\\''s'`);
    expect(shQuote('/Library/Application Support/x')).toBe("'/Library/Application Support/x'");
    for (const s of ['a b', "it's", '$(id)', 'a\\b', '"q"', '`x`', '']) {
      expect(execFileSync('/bin/sh', ['-c', `printf %s ${shQuote(s)}`]).toString()).toBe(s);
    }
  });

  it('quotes for AppleScript', () => {
    expect(appleScriptString('a "b" \\ c')).toBe('"a \\"b\\" \\\\ c"');
  });
});

describe('sudoers', () => {
  it('writes the exact sudoers rule', () => {
    expect(sudoersRule('matthieu', SYSTEM_PATHS.helper)).toBe(RULE_M);
    expect(() => sudoersRule('m', '/a b/x')).toThrow();
    expect(() => sudoersRule('m', '/a,b')).toThrow();
    for (const u of ['', 'a b', 'a,b', '-x', 'ALL=(root)', 'a\nb', '%admin']) expect(() => checkUser(u), u).toThrow();
    expect(checkUser('matthieu')).toBe('matthieu');
    expect(checkUser('first.last-2')).toBe('first.last-2');
  });

  it('the sudoers file the installer writes passes visudo', () => {
    const f = join(tmp(), 'rule');
    writeFileSync(f, `${sudoersRule('m', SYSTEM_PATHS.helper)}\n`, { mode: 0o440 });
    expect(() => execFileSync('/usr/sbin/visudo', ['-cf', f], { stdio: 'pipe' })).not.toThrow();
  });
});

describe('adminShell', () => {
  const HELPER = "#!/bin/sh\necho 'it works'\n";
  const b64 = (t: string) => Buffer.from(t).toString('base64');
  const sha = (t: string) => createHash('sha256').update(t).digest('hex');
  const JOB = { helperBase64: b64(HELPER), helperSha256: sha(HELPER), hosts: ['a.ai', 'b.ai'], user: 'm' };

  /** Runs the part of the install script that rebuilds and checks the helper, as the current user. */
  function runHelperPart(job: typeof JOB): { code: number; helper: string } {
    const dir = tmp();
    const lines = adminShell({ install: job, args: [] }, SYSTEM_PATHS).split('\n');
    const part = lines.slice(0, lines.findIndex((l) => l.includes('shasum')) + 1)
      .filter((l) => !l.startsWith('/usr/bin/install') && !l.startsWith('trap'))
      .map((l) => l.replace('/private/tmp/', `${dir}/`));
    part.push(`cp "$h" '${dir}/out'`);
    try {
      execFileSync('/bin/sh', ['-c', part.join('\n')], { stdio: 'pipe' });
      return { code: 0, helper: readFileSync(join(dir, 'out'), 'utf8') };
    } catch (e) {
      return { code: (e as { status: number }).status, helper: '' };
    }
  }

  it('installs in a safe order', () => {
    const text = adminShell({ install: JOB, args: ['block'] }, SYSTEM_PATHS);
    const lines = text.split('\n');
    expect(lines[0]).toBe('set -e');
    const at = (needle: string) => lines.findIndex((l) => l.includes(needle));
    // The helper travels inside the script, is rebuilt in a root-only temp file and checked.
    expect(at(`/usr/bin/printf '%s' '${JOB.helperBase64}' | /usr/bin/base64 -D > "$h"`)).toBeGreaterThan(0);
    expect(at('/usr/bin/shasum -a 256 "$h"')).toBeGreaterThan(at('base64 -D'));
    expect(text).toContain(`'${JOB.helperSha256}'`);
    expect(at(`/usr/bin/install -o root -g wheel -m 755 "$h" '/Library/PrivilegedHelperTools/forty-guard'`)).toBeGreaterThan(at('shasum'));
    // The list is written by root itself, from checked host names.
    expect(lines).toContain(`printf '%s\\n' 'a.ai' 'b.ai' > "$l"`);
    expect(lines).toContain(`/usr/bin/install -o root -g wheel -m 644 "$l" '/Library/PrivilegedHelperTools/forty-guard.hosts'`);
    expect(at('/usr/sbin/visudo -cf "$s"')).toBeGreaterThan(0);
    expect(at(`-m 440 "$s" '/etc/sudoers.d/forty-guard'`)).toBeGreaterThan(at('visudo'));
    expect(text).toContain(shQuote(sudoersRule('m', SYSTEM_PATHS.helper)));
    expect(lines.at(-1)).toBe("'/Library/PrivilegedHelperTools/forty-guard' 'block'");
  });

  it('root reads no file from the user folders (macOS protects the Desktop even from root)', () => {
    const text = adminShell({ install: JOB, args: ['block'] }, SYSTEM_PATHS);
    expect(text).not.toMatch(/\/Users\/|\/bin\/cat /);
  });

  it('rebuilds the exact helper from the script', () => {
    expect(runHelperPart(JOB)).toEqual({ code: 0, helper: HELPER });
  });

  it('the install script really stops when the helper does not match its hash', () => {
    expect(runHelperPart({ ...JOB, helperSha256: sha('something else') }).code).not.toBe(0);
  });

  it('refuses bad inputs', () => {
    for (const bad of ["a.ai' ; rm -rf / ; '", 'A.AI', '*.ai', 'x']) {
      expect(() => adminShell({ install: { ...JOB, hosts: [bad] }, args: [] }, SYSTEM_PATHS), bad).toThrow();
    }
    expect(() => adminShell({ install: { ...JOB, helperSha256: 'nothex' }, args: [] }, SYSTEM_PATHS)).toThrow();
    expect(() => adminShell({ install: { ...JOB, helperBase64: "abc'; id; '" }, args: [] }, SYSTEM_PATHS)).toThrow();
    expect(() => adminShell({ install: { ...JOB, helperBase64: '' }, args: [] }, SYSTEM_PATHS)).toThrow();
  });

  it('only runs the helper when there is nothing to install', () => {
    expect(adminShell({ args: ['unblock'] }, SYSTEM_PATHS))
      .toBe("set -e\n'/Library/PrivilegedHelperTools/forty-guard' 'unblock'");
  });
});

describe('error mapping', () => {
  it('maps sudo errors', () => {
    expect(sudoError('sudo: a password is required\n')).toBeInstanceOf(NeedsPasswordError);
    const e = sudoError('Pas pendant un examen.\n');
    expect(e).toBeInstanceOf(GuardError);
    expect(e.message).toBe('Pas pendant un examen.');
    expect(sudoError('').message).toBe('erreur inconnue');
  });

  it('maps osascript errors', () => {
    expect(osascriptError('0:1: execution error: User canceled. (-128)\n')).toBeInstanceOf(CancelledError);
    const e = osascriptError('0:1: execution error: Pas pendant un examen. (3)\n');
    expect(e).toBeInstanceOf(GuardError);
    expect(e.message).toBe('Pas pendant un examen.');
  });
});

describe('test runner', () => {
  const job = async (g: { bundledHelper: string }) => ({
    helperBase64: readFileSync(g.bundledHelper).toString('base64'),
    helperSha256: createHash('sha256').update(readFileSync(g.bundledHelper)).digest('hex'),
    hosts: ['a.ai'],
    user: 'm',
  });

  it('sudo -n needs the rule', async () => {
    const g = await makeTestGuard(tmp());
    await expect(g.priv.run(['block'])).rejects.toBeInstanceOf(NeedsPasswordError);
  });

  it('installs then blocks in one admin job', async () => {
    const root = tmp();
    const g = await makeTestGuard(root);
    await g.priv.runAsAdmin({ install: await job(g), args: ['block'] });
    expect(readFileSync(g.paths.helper)).toEqual(readFileSync(g.bundledHelper));
    expect(readFileSync(g.paths.list, 'utf8')).toBe(hostsListText({ services: [{ name: 'A', hosts: ['a.ai'] }] }));
    expect(readFileSync(g.paths.sudoers, 'utf8')).toBe(`${sudoersRule('m', g.paths.helper)}\n`);
    expect(blockState(readFileSync(g.paths.hosts, 'utf8'), ['a.ai'])).toBe('on');
    await expect(g.priv.run(['block'])).resolves.toBeUndefined();
    expect(await g.calls()).toContain('dscacheutil -flushcache');
  });

  it('refuses a helper that does not match its hash', async () => {
    const root = tmp();
    const g = await makeTestGuard(root);
    const j = { ...(await job(g)), helperBase64: Buffer.from('#!/bin/sh\necho evil\n').toString('base64') };
    await expect(g.priv.runAsAdmin({ install: j, args: ['block'] })).rejects.toBeInstanceOf(GuardError);
    expect(existsSync(g.paths.helper)).toBe(false);
    expect(existsSync(g.paths.sudoers)).toBe(false);
  });

  it('turns helper failures into GuardError', async () => {
    const g = await makeTestGuard(tmp());
    await g.priv.runAsAdmin({ install: await job(g), args: [] });
    await expect(g.priv.run(['nope'])).rejects.toBeInstanceOf(NeedsPasswordError);
    await expect(g.priv.run(['exam-start', '5', '1'])).rejects.toBeInstanceOf(GuardError);
    await expect(g.priv.runAsAdmin({ args: ['nope'] })).rejects.toThrow(new GuardError('Commande inconnue.'));
  });

  it('sudo -n only allows the verbs of the installed rule', async () => {
    const g = await makeTestGuard(tmp());
    await g.priv.runAsAdmin({ install: await job(g), args: ['block'] });
    writeFileSync(g.paths.sudoers, `${sudoersRule('m', g.paths.helper).replace(/, \S+ unblock/, '')}\n`);
    await expect(g.priv.run(['unblock'])).rejects.toBeInstanceOf(NeedsPasswordError);
    await expect(g.priv.run(['block'])).resolves.toBeUndefined();
  });

  it('a cancel changes nothing', async () => {
    const root = tmp();
    const g = await makeTestGuard(root);
    const before = readFileSync(g.paths.hosts, 'utf8');
    writeFileSync(join(root, 'cancel'), '');
    await expect(g.priv.runAsAdmin({ install: await job(g), args: ['block'] })).rejects.toBeInstanceOf(CancelledError);
    expect(readFileSync(g.paths.hosts, 'utf8')).toBe(before);
    expect(existsSync(g.paths.helper)).toBe(false);
  });
});
