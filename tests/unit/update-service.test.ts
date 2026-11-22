import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UpdateService } from '../../src/main/update/service';
import { CorruptDownloadError } from '../../src/main/update/downloader';
import type { CheckResult } from '../../src/main/update/checker';
import type { UpdateInfo } from '../../src/shared/types';

const info: UpdateInfo = {
  version: '0.2.0', notes: 'n', dmgName: 'Forty-0.2.0-arm64.dmg', dmgUrl: 'u', sha256: 'a'.repeat(64), pageUrl: 'p',
};
const DAY = 86_400_000;

function setup(over: Partial<ConstructorParameters<typeof UpdateService>[0]> = {}) {
  const deps = {
    check: vi.fn(async (): Promise<CheckResult> => ({ status: 'update', info })),
    download: vi.fn(async () => '/tmp/Forty-0.2.0-arm64.dmg'),
    open: vi.fn(async () => ''),
    reveal: vi.fn(),
    notify: vi.fn(),
    autoEnabled: vi.fn(async () => true),
    ...over,
  };
  return { svc: new UpdateService(deps), deps };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('UpdateService scheduling', () => {
  it('checks 10 s after start, then every 24 h', async () => {
    const { svc, deps } = setup();
    svc.start();
    await vi.advanceTimersByTimeAsync(9_999);
    expect(deps.check).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(deps.check).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(DAY);
    expect(deps.check).toHaveBeenCalledTimes(2);
    svc.stop();
  });

  it('skips automatic checks when turned off', async () => {
    const { svc, deps } = setup({ autoEnabled: vi.fn(async () => false) });
    svc.start();
    await vi.advanceTimersByTimeAsync(10_000 + DAY);
    expect(deps.check).not.toHaveBeenCalled();
    svc.stop();
  });

  it('notifies once per update found', async () => {
    const { svc, deps } = setup();
    svc.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(deps.notify).toHaveBeenCalledTimes(1);
    expect(deps.notify).toHaveBeenCalledWith(info);
    svc.stop();
  });
});

describe('UpdateService.downloadLatest', () => {
  it('says there is nothing to download before a check', async () => {
    const { svc } = setup();
    expect(await svc.downloadLatest()).toEqual({ ok: false, message: 'Aucune mise à jour à télécharger.' });
  });

  it('downloads and opens the DMG', async () => {
    const { svc, deps } = setup();
    await svc.checkNow();
    expect(await svc.downloadLatest()).toEqual({ ok: true, path: '/tmp/Forty-0.2.0-arm64.dmg' });
    expect(deps.download).toHaveBeenCalledWith(info);
    expect(deps.open).toHaveBeenCalledWith('/tmp/Forty-0.2.0-arm64.dmg');
  });

  it('shows the file in Finder and says so when the DMG cannot be opened', async () => {
    const reveal = vi.fn();
    const { svc } = setup({ open: vi.fn(async () => 'Failed to open'), reveal });
    await svc.checkNow();
    expect(await svc.downloadLatest()).toEqual({
      ok: false,
      message: "Le fichier est dans Téléchargements, mais il n'a pas pu s'ouvrir. Ouvre-le toi-même.",
    });
    expect(reveal).toHaveBeenCalledWith('/tmp/Forty-0.2.0-arm64.dmg');
  });

  it('explains a corrupt download', async () => {
    const { svc } = setup({ download: vi.fn(async () => { throw new CorruptDownloadError(); }) });
    await svc.checkNow();
    expect(await svc.downloadLatest()).toEqual({ ok: false, message: 'Le fichier téléchargé est abîmé. Réessaie plus tard.' });
  });

  it('explains any other failure', async () => {
    const { svc } = setup({ download: vi.fn(async () => { throw new Error('ECONNRESET'); }) });
    await svc.checkNow();
    expect(await svc.downloadLatest()).toEqual({ ok: false, message: 'Le téléchargement a échoué. Réessaie plus tard.' });
  });
});
