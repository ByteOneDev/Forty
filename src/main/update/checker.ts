import type { Arch, UpdateInfo } from '@shared/types';
import { findSumsUrl, parseSha256Sums, pickRelease } from './release';
import { isNewer } from './version';

export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<Response>;

export type CheckResult = { status: 'update'; info: UpdateInfo } | { status: 'up-to-date' } | { status: 'error' };

export const USER_AGENT = 'Forty-updater';
const TIMEOUT_MS = 15_000;

export const requestInit = () => ({ headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });

async function fetchSums(fetch: FetchLike, url: string | null): Promise<Map<string, string> | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, requestInit());
    return res.ok ? parseSha256Sums(await res.text()) : null;
  } catch {
    return null;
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
  const info = pickRelease(release, deps.arch, sums);
  if (!info || !isNewer(info.version, deps.currentVersion)) return { status: 'up-to-date' };
  return { status: 'update', info };
}
