import type { Arch, UpdateInfo } from '@shared/types';
import { parseVersion } from './version';

interface Asset { name: string; browser_download_url: string }

const SUMS_FILE = 'SHA256SUMS.txt';

/** Reads `shasum -a 256` output: "<hex>  name" or "<hex> *name". Junk lines are ignored. */
export function parseSha256Sums(text: string): Map<string, string> {
  const sums = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64}) [ *]?(\S.*)$/.exec(line.trim());
    if (m) sums.set(m[2].trim(), m[1].toLowerCase());
  }
  return sums;
}

function assetsOf(json: unknown): Asset[] | null {
  if (!json || typeof json !== 'object') return null;
  const assets = (json as { assets?: unknown }).assets;
  if (!Array.isArray(assets)) return null;
  return assets.filter(
    (a): a is Asset => !!a && typeof a.name === 'string' && typeof a.browser_download_url === 'string',
  );
}

export function findSumsUrl(json: unknown): string | null {
  return assetsOf(json)?.find((a) => a.name === SUMS_FILE)?.browser_download_url ?? null;
}

/** The update this Mac can install from a "latest release" JSON, or null if none can be verified. */
export function pickRelease(json: unknown, arch: Arch, sums: Map<string, string> | null): UpdateInfo | null {
  const assets = assetsOf(json);
  if (!assets || !sums) return null;
  const r = json as { tag_name?: unknown; draft?: unknown; prerelease?: unknown; body?: unknown; html_url?: unknown };
  if (r.draft === true || r.prerelease === true || typeof r.tag_name !== 'string') return null;
  const parsed = parseVersion(r.tag_name);
  if (!parsed) return null;
  const version = parsed.join('.');
  const dmgName = `Forty-${version}-${arch}.dmg`;
  const dmg = assets.find((a) => a.name === dmgName);
  const sha256 = sums.get(dmgName);
  if (!dmg || !sha256) return null;
  return {
    version,
    notes: typeof r.body === 'string' ? r.body : '',
    dmgName,
    dmgUrl: dmg.browser_download_url,
    sha256,
    pageUrl: typeof r.html_url === 'string' ? r.html_url : '',
  };
}
