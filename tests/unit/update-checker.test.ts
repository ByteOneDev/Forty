import { describe, expect, it, vi } from 'vitest';
import { checkForUpdate } from '../../src/main/update/checker';
import { release, sumsText } from './fixtures/release';

const FEED = 'https://api.example/latest';

function fakeFetch(routes: Record<string, () => Response | Promise<Response>>) {
  return vi.fn(async (url: string, _init?: { headers?: Record<string, string> }) => {
    const route = routes[url];
    if (!route) return new Response('not found', { status: 404 });
    return route();
  });
}

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

describe('checkForUpdate', () => {
  const fx = release();
  const sumsUrl = fx.assets[2].browser_download_url;
  const deps = (fetch: ReturnType<typeof fakeFetch>, currentVersion = '0.1.0') =>
    ({ fetch, feedUrl: FEED, currentVersion, arch: 'arm64' as const });

  it('finds a newer release and identifies itself to GitHub', async () => {
    const fetch = fakeFetch({ [FEED]: () => json(fx), [sumsUrl]: () => new Response(sumsText()) });
    const r = await checkForUpdate(deps(fetch));
    expect(r.status).toBe('update');
    if (r.status === 'update') expect(r.info.version).toBe('0.2.0');
    expect(fetch.mock.calls[0][1]?.headers?.['User-Agent']).toBe('Forty-updater');
  });

  it('is up to date on the same version', async () => {
    const fetch = fakeFetch({ [FEED]: () => json(fx), [sumsUrl]: () => new Response(sumsText()) });
    expect((await checkForUpdate(deps(fetch, '0.2.0'))).status).toBe('up-to-date');
  });

  it('reports an error when the network fails', async () => {
    const fetch = vi.fn(async () => { throw new TypeError('fetch failed'); });
    expect((await checkForUpdate({ fetch, feedUrl: FEED, currentVersion: '0.1.0', arch: 'arm64' })).status).toBe('error');
  });

  it('reports an error when GitHub refuses (rate limit)', async () => {
    const fetch = fakeFetch({ [FEED]: () => json({ message: 'rate limited' }, 403) });
    expect((await checkForUpdate(deps(fetch))).status).toBe('error');
  });

  it('reports an error on HTML instead of JSON', async () => {
    const fetch = fakeFetch({ [FEED]: () => new Response('<html>oops</html>') });
    expect((await checkForUpdate(deps(fetch))).status).toBe('error');
  });

  it('offers nothing when the release has no checksums file', async () => {
    const noSums = release({ assets: release().assets.slice(0, 2) });
    const fetch = fakeFetch({ [FEED]: () => json(noSums) });
    expect((await checkForUpdate(deps(fetch))).status).toBe('up-to-date');
  });

  it('reports an error when the checksums file cannot be downloaded', async () => {
    const fetch = fakeFetch({ [FEED]: () => json(fx) });
    expect((await checkForUpdate(deps(fetch))).status).toBe('error');
  });
});
