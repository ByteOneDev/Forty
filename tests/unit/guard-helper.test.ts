import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { HOST_RE, hostsListText } from '../../src/main/guard/blocklist';
import { BLOCK_BEGIN, BLOCK_END, blockState, readBlock } from '../../src/main/guard/hosts';
import type { GuardPaths } from '../../src/main/guard/privileged';
import { buildTestHelper, type TestOptions } from '../../src/main/guard/test-mode';

const LIST = { services: [{ name: 'A', hosts: ['a.ai'] }, { name: 'B', hosts: ['b.ai'] }] };
const ORIGINAL = '127.0.0.1\tlocalhost\n::1\tlocalhost\n';
const REAL_HELPER = resolve('resources/guard/forty-guard.sh');

let root = '';
let helper = '';
let paths: GuardPaths;

function sh(file: string, ...args: string[]): { code: number | null; stderr: string } {
  const r = spawnSync('/bin/sh', [file, ...args], { encoding: 'utf8', timeout: 15_000 });
  return { code: r.status, stderr: r.stderr };
}
const hosts = () => readFileSync(paths.hosts, 'utf8');
const calls = () => (existsSync(join(root, 'calls.log')) ? readFileSync(join(root, 'calls.log'), 'utf8') : '');
const until = () => join(paths.state, 'until');
const cutOn = () => existsSync(until()) || existsSync(join(root, 'pf-anchor'));

async function waitFor(cond: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return cond();
}

async function setup(opts?: TestOptions) {
  root = mkdtempSync(join(tmpdir(), 'forty-guard-'));
  ({ helper, paths } = await buildTestHelper(root, opts));
  spawnSync('/bin/mkdir', ['-p', join(root, 'helper')]);
  writeFileSync(paths.list, hostsListText(LIST));
}

beforeEach(() => setup());

describe('forty-guard block / unblock', () => {
  it('block adds one block and keeps the other lines', () => {
    expect(sh(helper, 'block').code).toBe(0);
    expect(sh(helper, 'block').code).toBe(0);
    const text = hosts();
    expect(text.startsWith(ORIGINAL)).toBe(true);
    const lines = text.split('\n');
    expect(lines.filter((l) => l === '0.0.0.0 a.ai')).toHaveLength(1);
    expect(lines.filter((l) => l === ':: a.ai')).toHaveLength(1);
    expect(lines.filter((l) => l === BLOCK_BEGIN)).toHaveLength(1);
    expect(lines.filter((l) => l === BLOCK_END)).toHaveLength(1);
    expect(blockState(text, ['a.ai', 'b.ai'])).toBe('on');
    expect(blockState(text, ['a.ai'])).toBe('partial');
    expect(readBlock(text)).toEqual({ state: 'ok', hosts: ['a.ai', 'b.ai'] });
    expect(calls()).toContain('dscacheutil -flushcache');
    expect(calls()).toContain('killall -HUP mDNSResponder');
  });

  it('block works on a hosts file without a final newline', () => {
    writeFileSync(paths.hosts, '127.0.0.1 localhost');
    expect(sh(helper, 'block').code).toBe(0);
    const lines = hosts().split('\n');
    expect(lines[0]).toBe('127.0.0.1 localhost');
    expect(lines[1]).toBe(BLOCK_BEGIN);
  });

  it('unblock removes only the block', () => {
    sh(helper, 'block');
    expect(sh(helper, 'unblock').code).toBe(0);
    expect(hosts()).toBe(ORIGINAL);
    expect(blockState(hosts(), ['a.ai', 'b.ai'])).toBe('off');
    expect(sh(helper, 'unblock').code).toBe(0);
    expect(hosts()).toBe(ORIGINAL);
  });

  it('refuses a damaged block and keeps the file', () => {
    const damaged = [
      `${ORIGINAL}${BLOCK_BEGIN}\n0.0.0.0 a.ai\nmine\n`,
      `${ORIGINAL}${BLOCK_BEGIN}\n${BLOCK_BEGIN}\n${BLOCK_END}\n`,
      `${ORIGINAL}${BLOCK_END}\nmine\n${BLOCK_BEGIN}\n`,
      `${ORIGINAL}${BLOCK_BEGIN}\n${BLOCK_END}\n${BLOCK_BEGIN}\n${BLOCK_END}\n`,
    ];
    for (const text of damaged) {
      writeFileSync(paths.hosts, text);
      const b = sh(helper, 'block');
      expect(b.code).toBe(4);
      expect(b.stderr).toContain('Le fichier /etc/hosts a un bloc Forty abîmé. Enlève les lignes Forty à la main.');
      expect(sh(helper, 'unblock').code).toBe(4);
      expect(hosts()).toBe(text);
      expect(readBlock(text)).toEqual({ state: 'broken' });
      expect(blockState(text, ['a.ai', 'b.ai'])).toBe('partial');
    }
  });

  it('refuses a bad list and keeps the file', () => {
    for (const list of ['evil.com 1.2.3.4\n', '*.ai\n', '../x\n', 'A.AI\n', 'a.ai\n\nb.ai\n', '']) {
      writeFileSync(paths.list, list);
      const r = sh(helper, 'block');
      expect(r.code, JSON.stringify(list)).toBe(6);
      expect(r.stderr).toContain('La liste des sites est abîmée.');
      expect(hosts()).toBe(ORIGINAL);
    }
  });

  it('refuses an unknown verb', () => {
    const r = sh(helper, 'nope');
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('Commande inconnue.');
    expect(sh(helper).code).toBe(2);
  });
});

describe('forty-guard exam', () => {
  it('starts and stops the internet cut', () => {
    const before = Math.floor(Date.now() / 1000);
    expect(sh(helper, 'exam-start', '60', String(process.pid)).code).toBe(0);
    expect(readFileSync(join(root, 'pf-anchor'), 'utf8')).toContain('block drop out quick all');
    expect(readFileSync(join(paths.state, 'token'), 'utf8').trim()).toBe('4242');
    const [end, pid] = readFileSync(until(), 'utf8').trim().split(' ').map(Number);
    expect(end).toBeGreaterThanOrEqual(before + 60);
    expect(end).toBeLessThanOrEqual(before + 63);
    expect(pid).toBe(process.pid);

    const u = sh(helper, 'unblock');
    expect(u.code).toBe(3);
    expect(u.stderr).toContain('Pas pendant un examen.');

    expect(sh(helper, 'exam-stop').code).toBe(0);
    for (const f of [join(root, 'pf-anchor'), join(root, 'pf-enabled'), until(), join(paths.state, 'token')]) {
      expect(existsSync(f), f).toBe(false);
    }
    expect(calls()).toContain('pfctl -X 4242');
    expect(sh(helper, 'exam-stop').code).toBe(0);
  });

  it('checks the exam arguments', () => {
    const pid = String(process.pid);
    for (const args of [[], ['60'], ['9', pid], ['28801', pid], ['abc', pid], ['60', '12x'], ['60', pid, 'extra'], ['', pid], ['-5', pid]]) {
      const r = sh(helper, 'exam-start', ...args);
      expect(r.code, JSON.stringify(args)).toBe(2);
      expect(r.stderr).toContain('Durée ou numéro invalide.');
      expect(existsSync(until())).toBe(false);
    }
  });

  it('gives internet back when Forty dies', async () => {
    const child = spawn('/bin/sleep', ['2']);
    expect(sh(helper, 'exam-start', '60', String(child.pid)).code).toBe(0);
    expect(cutOn()).toBe(true);
    await new Promise((r) => child.on('exit', r));
    expect(await waitFor(() => !cutOn(), 5_000)).toBe(true);
    expect(existsSync(join(root, 'pf-enabled'))).toBe(false);
  }, 15_000);

  it('gives internet back at the deadline', async () => {
    expect(sh(helper, 'exam-start', '10', String(process.pid)).code).toBe(0);
    expect(cutOn()).toBe(true);
    expect(await waitFor(() => !cutOn(), 15_000)).toBe(true);
  }, 20_000);

  it('a replaced exam stops the old watchdog', async () => {
    const pid = String(process.pid);
    expect(sh(helper, 'exam-start', '10', pid).code).toBe(0);
    expect(sh(helper, 'exam-start', '60', pid).code).toBe(0);
    await new Promise((r) => setTimeout(r, 13_000));
    expect(cutOn()).toBe(true);
    expect(sh(helper, 'exam-stop').code).toBe(0);
    expect(cutOn()).toBe(false);
  }, 20_000);

  it('stops and cleans up when pf does not start', async () => {
    await setup({ pfBroken: true });
    const r = sh(helper, 'exam-start', '60', String(process.pid));
    expect(r.code).toBe(5);
    expect(r.stderr).toContain("Le pare-feu n'a pas démarré.");
    expect(existsSync(until())).toBe(false);
    expect(existsSync(join(paths.state, 'token'))).toBe(false);
    expect(existsSync(join(root, 'pf-enabled'))).toBe(false);
  });
});

describe('forty-guard exam, hostile cases', () => {
  const nothingCut = () => !existsSync(until()) && !existsSync(join(root, 'pf-anchor')) && !existsSync(join(root, 'pf-enabled'));

  it('refuses numbers with leading zeros before touching pf', () => {
    const pid = String(process.pid);
    for (const args of [['00099', pid], ['010', pid], ['60', `0${pid}`]]) {
      const r = sh(helper, 'exam-start', ...args);
      expect(r.code, JSON.stringify(args)).toBe(2);
      expect(nothingCut()).toBe(true);
    }
  });

  it('gives internet back even when nohup cannot detach', async () => {
    await setup({ nohupBroken: true });
    expect(sh(helper, 'exam-start', '10', String(process.pid)).code).toBe(0);
    expect(cutOn()).toBe(true);
    expect(await waitFor(() => !cutOn(), 15_000)).toBe(true);
  }, 20_000);

  it('the watchdog says it is running before exam-start returns', () => {
    expect(sh(helper, 'exam-start', '60', String(process.pid)).code).toBe(0);
    expect(readFileSync(join(paths.state, 'watchdog'), 'utf8').trim()).toBe(readFileSync(until(), 'utf8').trim());
    expect(sh(helper, 'exam-stop').code).toBe(0);
    expect(existsSync(join(paths.state, 'watchdog'))).toBe(false);
  });

  it('a killed exam-start leaves internet on', async () => {
    await setup({ slowPfEnable: true });
    const child = spawn('/bin/sh', [helper, 'exam-start', '60', String(process.pid)]);
    await waitFor(() => calls().includes('pfctl -E'), 3_000);
    child.kill('SIGTERM');
    await new Promise((r) => child.on('exit', r));
    expect(await waitFor(nothingCut, 6_000)).toBe(true);
  }, 15_000);

  it('refuses to say "cut" when pf never reads our anchor', async () => {
    await setup({ mainNoAnchor: true });
    const r = sh(helper, 'exam-start', '60', String(process.pid));
    expect(r.code).toBe(5);
    expect(nothingCut()).toBe(true);
  });
});

describe('the real helper', () => {
  it('refuses to run without root', () => {
    const r = sh(REAL_HELPER, 'block');
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('Il faut être administrateur.');
  });

  it('reads no environment and uses fixed paths', () => {
    const text = readFileSync(REAL_HELPER, 'utf8');
    for (const v of ['${FORTY', '$FORTY', '$HOME', '${HOME', '$TMPDIR', '$USER']) expect(text).not.toContain(v);
    const lines = text.split('\n');
    expect(lines[0]).toBe('#!/bin/sh');
    expect(lines).toContain('PATH=/usr/sbin:/usr/bin:/sbin:/bin');
    expect(lines).toContain('HOSTS=/etc/hosts');
    expect(lines).toContain('LIST=/Library/PrivilegedHelperTools/forty-guard.hosts');
    expect(lines).toContain('STATE=/var/run/forty-guard');
    expect(lines).toContain('REQUIRE_ROOT=1');
    expect(text).toContain(HOST_RE.source);
  });

  it('refuses a test root that could break the quoting', async () => {
    await expect(buildTestHelper(join(tmpdir(), "it's"))).rejects.toThrow();
  });
});
