import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Blocklist } from '@shared/guard';
import { BLOCK_BEGIN } from '../../src/main/guard/hosts';
import { NeedsPasswordError, sudoersRule, type AdminJob, type Privileged } from '../../src/main/guard/privileged';
import { GuardService } from '../../src/main/guard/service';
import { makeTestGuard, type TestGuard } from '../../src/main/guard/test-mode';

const LIST: Blocklist = { services: [{ name: 'A', hosts: ['a.ai'] }, { name: 'B', hosts: ['b.ai'] }] };
const tmp = () => mkdtempSync(join(tmpdir(), 'forty-gsvc-'));

interface Spy extends Privileged { runs: string[][]; admins: AdminJob[] }
function spy(inner: Privileged): Spy {
  const s: Spy = {
    runs: [], admins: [],
    run: (args) => { s.runs.push(args); return inner.run(args); },
    runAsAdmin: (job) => { s.admins.push(job); return inner.runAsAdmin(job); },
  };
  return s;
}

async function setup(
  blocklist: Blocklist = LIST, root = tmp(), wrap: (p: Privileged) => Privileged = (p) => p,
  verifyUser?: (reason: string) => Promise<boolean>,
) {
  const g: TestGuard = await makeTestGuard(root);
  const priv = spy(wrap(g.priv));
  const svc = new GuardService({
    paths: g.paths, priv, bundledHelper: g.bundledHelper, blocklist,
    user: 'm', pid: process.pid, now: Date.now, verifyUser,
  });
  return { g, priv, svc, root };
}

describe('GuardService', () => {
  it('starts with nothing', async () => {
    const { svc } = await setup();
    expect(await svc.status()).toEqual({ helper: 'missing', aiBlock: 'off', examUntil: null, services: ['A', 'B'] });
  });

  it('enables with one password, then without', async () => {
    const { svc, priv } = await setup();
    const r = await svc.enable();
    expect(r.ok).toBe(true);
    expect(r.message).toBe("C'est fait : les sites d'IA sont bloqués ✓ Redémarre ton navigateur pour que ça marche partout.");
    expect(priv.admins).toHaveLength(1);
    expect(priv.admins[0].install).toMatchObject({ hosts: ['a.ai', 'b.ai'], user: 'm' });
    expect(priv.admins[0].install!.helperSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(priv.admins[0].args).toEqual(['block']);
    expect(r.status).toMatchObject({ helper: 'ready', aiBlock: 'on' });
    const again = await svc.enable();
    expect(again.ok).toBe(true);
    expect(priv.runs).toEqual([['block']]);
    expect(priv.admins).toHaveLength(1);
  });

  it('falls back to the password when sudo -n is refused', async () => {
    let refuse = false;
    const { svc, priv } = await setup(LIST, tmp(), (p) => ({
      run: (args) => (refuse ? Promise.reject(new NeedsPasswordError('x')) : p.run(args)),
      runAsAdmin: (job) => p.runAsAdmin(job),
    }));
    await svc.enable();
    refuse = true;
    const r = await svc.enable();
    expect(r.ok).toBe(true);
    expect(priv.admins).toHaveLength(2);
    expect(priv.admins[1]).toEqual({ args: ['block'] });
  });

  it('disables only with the password', async () => {
    const { svc, priv } = await setup();
    await svc.enable();
    const r = await svc.disable();
    expect(r).toMatchObject({ ok: true, message: 'Le blocage est enlevé.' });
    expect(priv.admins.at(-1)).toEqual({ args: ['unblock'] });
    expect(r.status.aiBlock).toBe('off');
  });

  it('removes the block with Touch ID, without the password', async () => {
    const reasons: string[] = [];
    const { svc, priv } = await setup(LIST, tmp(), undefined, async (r) => { reasons.push(r); return true; });
    await svc.enable();
    const r = await svc.disable();
    expect(r).toMatchObject({ ok: true, message: 'Le blocage est enlevé.' });
    expect(reasons).toEqual(["enlever le blocage des sites d'IA"]);
    expect(priv.runs.at(-1)).toEqual(['unblock']);
    expect(priv.admins).toHaveLength(1);
    expect(r.status.aiBlock).toBe('off');
  });

  it('asks for the password when Touch ID says no', async () => {
    const { svc, priv } = await setup(LIST, tmp(), undefined, async () => false);
    await svc.enable();
    const r = await svc.disable();
    expect(r).toMatchObject({ ok: true, message: 'Le blocage est enlevé.' });
    expect(priv.runs).toEqual([]);
    expect(priv.admins.at(-1)).toEqual({ args: ['unblock'] });
  });

  it('asks for the password when the installed rule is older than Touch ID', async () => {
    const { svc, priv, g } = await setup(LIST, tmp(), undefined, async () => true);
    await svc.enable();
    writeFileSync(g.paths.sudoers, `${sudoersRule('m', g.paths.helper).replace(/, \S+ unblock/, '')}\n`);
    const r = await svc.disable();
    expect(r).toMatchObject({ ok: true, message: 'Le blocage est enlevé.' });
    expect(priv.admins.at(-1)).toEqual({ args: ['unblock'] });
  });

  it('does not use Touch ID to install', async () => {
    let asked = 0;
    const { svc, priv } = await setup(LIST, tmp(), undefined, async () => { asked++; return true; });
    const r = await svc.disable();
    expect(r.ok).toBe(true);
    expect(asked).toBe(0);
    expect(priv.admins[0].install).toBeDefined();
  });

  it('never disables during an exam', async () => {
    let asked = 0;
    const { svc, priv } = await setup(LIST, tmp(), undefined, async () => { asked++; return true; });
    await svc.enable();
    const t = Date.now();
    const s = await svc.examStart(60);
    expect(s).toMatchObject({ ok: true, message: 'Internet est coupé.' });
    const until = Date.parse(s.status.examUntil!);
    expect(Math.abs(until - (t + 60_000))).toBeLessThan(3_000);
    const calls = priv.runs.length + priv.admins.length;
    const d = await svc.disable();
    expect(d).toMatchObject({ ok: false, message: 'Pas pendant un examen.' });
    expect(priv.runs.length + priv.admins.length).toBe(calls);
    expect(d.status.aiBlock).toBe('on');
    expect(asked).toBe(0);
    const stop = await svc.examStop();
    expect(stop).toMatchObject({ ok: true, message: 'Internet est revenu ✓' });
    expect(stop.status.examUntil).toBeNull();
  });

  it('refuses a bad exam length', async () => {
    const { svc, priv } = await setup();
    for (const s of [9, 28801, 1.5, Number.NaN]) {
      expect(await svc.examStart(s)).toMatchObject({ ok: false, message: 'Durée invalide.' });
    }
    expect(priv.runs.length + priv.admins.length).toBe(0);
  });

  it('cleans up an exam left by a crash', async () => {
    const root = tmp();
    const first = await setup(LIST, root);
    await first.svc.enable();
    await first.svc.examStart(600);
    const second = await setup(LIST, root);
    const r = await second.svc.startup();
    expect(r).toMatchObject({ ok: true, message: 'Internet est revenu ✓' });
    expect(r!.status.examUntil).toBeNull();
    expect(await second.svc.startup()).toBeNull();
  });

  it('asks again when the list changed', async () => {
    const root = tmp();
    await (await setup(LIST, root)).svc.enable();
    const bigger: Blocklist = { services: [...LIST.services, { name: 'C', hosts: ['c.ai'] }] };
    const { svc, priv, g } = await setup(bigger, root);
    expect(await svc.status()).toMatchObject({ helper: 'outdated', aiBlock: 'partial' });
    const r = await svc.enable();
    expect(r.ok).toBe(true);
    expect(priv.admins).toHaveLength(1);
    expect(priv.admins[0].install).toBeDefined();
    expect(r.status).toMatchObject({ helper: 'ready', aiBlock: 'on' });
    expect(readFileSync(g.paths.hosts, 'utf8')).toContain('0.0.0.0 c.ai');
  });

  it('a cancel changes nothing', async () => {
    const { svc, root } = await setup();
    writeFileSync(join(root, 'cancel'), '');
    const r = await svc.enable();
    expect(r).toMatchObject({ ok: false, message: "Tu as annulé : rien n'a changé." });
    expect(r.status).toMatchObject({ helper: 'missing', aiBlock: 'off' });
  });

  it('says what went wrong', async () => {
    const { svc, g } = await setup();
    writeFileSync(g.paths.hosts, `127.0.0.1 localhost\n${BLOCK_BEGIN}\n`);
    const r = await svc.enable();
    expect(r.ok).toBe(false);
    expect(r.message).toBe("Ça n'a pas marché : Le fichier /etc/hosts a un bloc Forty abîmé. Enlève les lignes Forty à la main.");
    expect(r.status.aiBlock).toBe('partial');
  });

  it('runs one action at a time', async () => {
    const events: string[] = [];
    let n = 0;
    const { svc } = await setup(LIST, tmp(), (p) => {
      const timed = async (f: () => Promise<void>) => {
        const id = n++;
        events.push(`start ${id}`);
        await new Promise((r) => setTimeout(r, 50));
        await f();
        events.push(`end ${id}`);
      };
      return { run: (a) => timed(() => p.run(a)), runAsAdmin: (j) => timed(() => p.runAsAdmin(j)) };
    });
    const [a, b] = await Promise.all([svc.enable(), svc.examStart(60)]);
    expect(a.ok && b.ok).toBe(true);
    expect(events).toEqual(['start 0', 'end 0', 'start 1', 'end 1']);
    await svc.examStop();
  });
});
