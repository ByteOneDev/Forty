import { execFileSync } from 'node:child_process';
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
  it('installs in a safe order', () => {
    const lines = adminShell(
      { install: { helper: '/App/forty-guard.sh', list: "/U/it's/list", user: 'm' }, args: ['block'] },
      SYSTEM_PATHS,
    ).split('\n');
    expect(lines[0]).toBe('set -e');
    const visudo = lines.findIndex((l) => l.includes('/usr/sbin/visudo -cf "$tmp"'));
    const sudoers = lines.findIndex((l) => l.includes('-m 440 "$tmp"'));
    expect(visudo).toBeGreaterThan(0);
    expect(sudoers).toBeGreaterThan(visudo);
    expect(lines).toContain("/usr/bin/install -o root -g wheel -m 755 '/App/forty-guard.sh' '/Library/PrivilegedHelperTools/forty-guard'");
    expect(lines).toContain(`/usr/bin/install -o root -g wheel -m 644 '/U/it'\\''s/list' '/Library/PrivilegedHelperTools/forty-guard.hosts'`);
    expect(lines).toContain("/usr/bin/install -o root -g wheel -m 440 \"$tmp\" '/etc/sudoers.d/forty-guard'");
    expect(lines.join('\n')).toContain(shQuote(sudoersRule('m', SYSTEM_PATHS.helper)));
    expect(lines.at(-1)).toBe("'/Library/PrivilegedHelperTools/forty-guard' 'block'");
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
  const list = (root: string) => {
    const f = join(root, 'staged.hosts');
    writeFileSync(f, hostsListText({ services: [{ name: 'A', hosts: ['a.ai'] }] }));
    return f;
  };

  it('sudo -n needs the rule', async () => {
    const g = await makeTestGuard(tmp());
    await expect(g.priv.run(['block'])).rejects.toBeInstanceOf(NeedsPasswordError);
  });

  it('installs then blocks in one admin job', async () => {
    const root = tmp();
    const g = await makeTestGuard(root);
    const staged = list(root);
    await g.priv.runAsAdmin({ install: { helper: g.bundledHelper, list: staged, user: 'm' }, args: ['block'] });
    expect(readFileSync(g.paths.helper)).toEqual(readFileSync(g.bundledHelper));
    expect(readFileSync(g.paths.list)).toEqual(readFileSync(staged));
    expect(readFileSync(g.paths.sudoers, 'utf8')).toBe(`${sudoersRule('m', g.paths.helper)}\n`);
    expect(blockState(readFileSync(g.paths.hosts, 'utf8'), ['a.ai'])).toBe('on');
    await expect(g.priv.run(['block'])).resolves.toBeUndefined();
    expect(await g.calls()).toContain('dscacheutil -flushcache');
  });

  it('turns helper failures into GuardError', async () => {
    const root = tmp();
    const g = await makeTestGuard(root);
    await g.priv.runAsAdmin({ install: { helper: g.bundledHelper, list: list(root), user: 'm' }, args: [] });
    await expect(g.priv.run(['nope'])).rejects.toThrow(new GuardError('Commande inconnue.'));
    await expect(g.priv.runAsAdmin({ args: ['nope'] })).rejects.toThrow(new GuardError('Commande inconnue.'));
  });

  it('a cancel changes nothing', async () => {
    const root = tmp();
    const g = await makeTestGuard(root);
    const before = readFileSync(g.paths.hosts, 'utf8');
    writeFileSync(join(root, 'cancel'), '');
    await expect(g.priv.runAsAdmin({ install: { helper: g.bundledHelper, list: list(root), user: 'm' }, args: ['block'] }))
      .rejects.toBeInstanceOf(CancelledError);
    expect(readFileSync(g.paths.hosts, 'utf8')).toBe(before);
    expect(existsSync(g.paths.helper)).toBe(false);
  });
});
