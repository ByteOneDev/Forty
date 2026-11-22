import type { Arch, CheckResult } from '@shared/types';
import { findSumsUrl, parseSha256Sums, pickRelease } from './release';
import { isNewer } from './version';

export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<Response>;

export type { CheckResult };

export const USER_AGENT = 'Forty-updater';
const TIMEOUT_MS = 15_000;

export const requestInit = () => ({ headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });

/** null: the release has no checksums file. 'error': it has one but it could not be downloaded. */
async function fetchSums(fetch: FetchLike, url: string | null): Promise<Map<string, string> | null | 'error'> {
  if (!url) return null;
  try {
    const res = await fetch(url, requestInit());
    return res.ok ? parseSha256Sums(await res.text()) : 'error';
  } catch {
    return 'error';
  }
}

export async function checkForUpdate(deps: {
  fetch: FetchLike; feedUrl: string; currentVersion: string; arch: Arch;
}): Promise<CheckResult> {
  let release: unknown;
  try {
    const res = await deps.fetch(deps.feedUrl, requestInit());
    if (!res.ok) return { status: 'error' };
    release = JSON.parse(await res.text());
  } catch {
    return { status: 'error' };
  }
  const sums = await fetchSums(deps.fetch, findSumsUrl(release));
  if (sums === 'error') return { status: 'error' };
  const info = pickRelease(release, deps.arch, sums);
  if (!info || !isNewer(info.version, deps.currentVersion)) return { status: 'up-to-date' };
  return { status: 'update', info };
}
