// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GuardOutcome, GuardStatus } from '@shared/guard';
import type { FortyApi } from '@shared/types';
import { GuardProvider } from '../../src/renderer/state/guard-context';
import { GuardBadge } from '../../src/renderer/components/GuardBadge';
import { GuardSection } from '../../src/renderer/components/GuardSection';

afterEach(cleanup);

const SERVICES = ['ChatGPT', 'Claude', 'Gemini'];
const st = (patch: Partial<GuardStatus> = {}): GuardStatus => ({
  helper: 'missing', aiBlock: 'off', examUntil: null, services: SERVICES, ...patch,
});
const outcome = (message: string, status: GuardStatus, ok = true): GuardOutcome => ({ ok, message, status });

function setup(status: GuardStatus, extra: Partial<FortyApi['guard']> = {}, autoScroll = false) {
  const guard: FortyApi['guard'] = {
    status: vi.fn(async () => status),
    enable: vi.fn(async () => outcome('ok', status)),
    disable: vi.fn(async () => outcome('ok', status)),
    examStart: vi.fn(async () => outcome('ok', status)),
    examStop: vi.fn(async () => outcome('ok', status)),
    ...extra,
  };
  (window as unknown as { forty: FortyApi }).forty = { guard } as unknown as FortyApi;
  const open = vi.fn();
  render(
    <GuardProvider>
      <header><GuardBadge onOpenSettings={open} /></header>
      <GuardSection autoScroll={autoScroll} />
    </GuardProvider>,
  );
  return { guard, open };
}
const badge = () => within(screen.getByRole('banner')).getByRole('button');

describe('GuardSection and GuardBadge', () => {
  it('invites to block when off', async () => {
    const { open } = setup(st());
    expect(await screen.findByText("Le blocage est éteint. Les sites d'IA sont ouverts.")).toBeTruthy();
    expect(screen.getByRole('button', { name: "Bloquer les sites d'IA" })).toBeTruthy();
    expect(screen.getByText("macOS va te demander ton mot de passe. C'est la fenêtre officielle du Mac.")).toBeTruthy();
    expect(badge().textContent).toBe("Bloquer l'IA");
    fireEvent.click(badge());
    expect(open).toHaveBeenCalled();
  });

  it('blocks and says so', async () => {
    const on = st({ helper: 'ready', aiBlock: 'on' });
    const msg = "C'est fait : les sites d'IA sont bloqués ✓ Redémarre ton navigateur pour que ça marche partout.";
    setup(st(), { enable: vi.fn(async () => outcome(msg, on)) });
    fireEvent.click(await screen.findByRole('button', { name: "Bloquer les sites d'IA" }));
    expect((await screen.findByRole('status')).textContent).toBe(msg);
    expect(screen.getByText('Le blocage est actif ✓')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Enlever le blocage' })).toBeTruthy();
    expect(badge().textContent).toBe('🛡 IA bloquée');
  });

  it('asks before removing the block, in another place than the block button', async () => {
    const { guard } = setup(st({ helper: 'ready', aiBlock: 'on' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Enlever le blocage' }));
    expect(guard.disable).not.toHaveBeenCalled();
    expect(screen.getByText("Les sites d'IA seront ouverts. Tu es sûr ?")).toBeTruthy();
    expect(screen.getByText('Le Mac va vérifier que c\'est toi : Touch ID ou ton mot de passe.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Enlever le blocage' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Non, garder le blocage' }));
    expect(guard.disable).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Enlever le blocage' }));
    fireEvent.click(screen.getByRole('button', { name: 'Oui, enlever le blocage' }));
    expect(guard.disable).toHaveBeenCalledTimes(1);
  });

  it('after blocking, the remove button is not where the block button was', async () => {
    const on = st({ helper: 'ready', aiBlock: 'on' });
    setup(st(), { enable: vi.fn(async () => outcome('ok', on)) });
    fireEvent.click(await screen.findByRole('button', { name: "Bloquer les sites d'IA" }));
    await screen.findByText('Le blocage est actif ✓');
    // A second click on the same spot must not start removing the block: it sits below the list.
    const list = screen.getByText('Voir les sites bloqués').closest('details')!;
    const remove = screen.getByRole('button', { name: 'Enlever le blocage' });
    expect(list.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('scrolls to itself when opened from the badge', async () => {
    const seen: string[] = [];
    const proto = HTMLElement.prototype as unknown as { scrollIntoView?: () => void };
    proto.scrollIntoView = function (this: HTMLElement) { seen.push(this.textContent ?? ''); };
    try {
      setup(st(), {}, true);
      await screen.findByText("Le blocage est éteint. Les sites d'IA sont ouverts.");
      expect(seen.some((t) => t.startsWith("Sites d'IA"))).toBe(true);
    } finally {
      delete proto.scrollIntoView;
    }
  });

  it('does not scroll when opened normally', async () => {
    let calls = 0;
    const proto = HTMLElement.prototype as unknown as { scrollIntoView?: () => void };
    proto.scrollIntoView = () => { calls++; };
    try {
      setup(st());
      await screen.findByText("Le blocage est éteint. Les sites d'IA sont ouverts.");
      expect(calls).toBe(0);
    } finally {
      delete proto.scrollIntoView;
    }
  });

  it('asks to update a changed list', async () => {
    setup(st({ helper: 'outdated', aiBlock: 'partial' }));
    expect(await screen.findByText('La liste des sites a changé. Mets le blocage à jour.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mettre à jour le blocage' })).toBeTruthy();
    expect(badge().textContent).toBe('🛡 Blocage à mettre à jour');
  });

  it('asks to update when the helper is outdated but the block is on', async () => {
    setup(st({ helper: 'outdated', aiBlock: 'on' }));
    expect(await screen.findByRole('button', { name: 'Mettre à jour le blocage' })).toBeTruthy();
  });

  it('locks the block during an exam', async () => {
    const until = new Date(2026, 10, 29, 15, 7).toISOString();
    setup(st({ helper: 'ready', aiBlock: 'on', examUntil: until }));
    const remove = await screen.findByRole('button', { name: 'Enlever le blocage' });
    expect((remove as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Pas pendant un examen.')).toBeTruthy();
    expect(screen.queryByText(/Touch ID/)).toBeNull();
    expect(screen.getByText("Internet est coupé jusqu'à 15:07.")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Essayer : couper internet 1 minute' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Rétablir internet' }) as HTMLButtonElement).disabled).toBe(false);
    expect(badge().textContent).toBe('🌐 Internet coupé');
  });

  it('tries the cut for one minute', async () => {
    const { guard } = setup(st({ helper: 'ready', aiBlock: 'on' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Essayer : couper internet 1 minute' }));
    expect(guard.examStart).toHaveBeenCalledWith(60);
  });

  it('gives internet back', async () => {
    const { guard } = setup(st());
    fireEvent.click(await screen.findByRole('button', { name: 'Rétablir internet' }));
    expect(guard.examStop).toHaveBeenCalled();
  });

  it('lists the blocked services', async () => {
    setup(st());
    await screen.findByText('Voir les sites bloqués');
    for (const name of SERVICES) expect(screen.getByText(name)).toBeTruthy();
  });

  it('shows a cancel calmly', async () => {
    const off = st();
    setup(off, { enable: vi.fn(async () => outcome("Tu as annulé : rien n'a changé.", off, false)) });
    fireEvent.click(await screen.findByRole('button', { name: "Bloquer les sites d'IA" }));
    expect((await screen.findByRole('status')).textContent).toBe("Tu as annulé : rien n'a changé.");
  });

  it('says when the guard is unavailable', async () => {
    setup(st(), { status: vi.fn(async () => { throw new Error("Error invoking remote method 'guard:status': Error: blocklist: bad"); }) });
    expect(await screen.findByText('blocklist: bad')).toBeTruthy();
    expect(screen.getByRole('banner').querySelector('button')).toBeNull();
  });
});
