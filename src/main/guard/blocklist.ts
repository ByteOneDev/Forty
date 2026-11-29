import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Blocklist } from '@shared/guard';

/** A host name with at least one dot, lower case. The root helper checks the same pattern. */
export const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

const fail = (why: string): never => {
  throw new Error(`blocklist: ${why}`);
};

/** Checks the content file: services with a name and valid, unique host names. */
export function parseBlocklist(raw: unknown): Blocklist {
  const services = (raw && typeof raw === 'object' ? (raw as { services?: unknown }).services : undefined);
  if (!Array.isArray(services) || services.length === 0) fail('"services" must be a non-empty list');
  const seen = new Set<string>();
  for (const s of services as unknown[]) {
    const { name, hosts } = (s && typeof s === 'object' ? s : {}) as { name?: unknown; hosts?: unknown };
    if (typeof name !== 'string' || !name.trim()) fail('every service needs a name');
    if (!Array.isArray(hosts) || hosts.length === 0) fail(`${String(name)}: "hosts" must be a non-empty list`);
    for (const h of hosts as unknown[]) {
      if (typeof h !== 'string' || !HOST_RE.test(h)) fail(`${String(name)}: bad host ${JSON.stringify(h)}`);
      if (seen.has(h as string)) fail(`${h as string} is listed twice`);
      seen.add(h as string);
    }
  }
  return raw as Blocklist;
}

export async function loadBlocklist(contentRoot: string): Promise<Blocklist> {
  return parseBlocklist(JSON.parse(await readFile(join(contentRoot, 'blocklist.json'), 'utf8')));
}

/** The list file the root helper reads: every host, sorted, one per line. */
export function hostsListText(b: Blocklist): string {
  return `${[...new Set(b.services.flatMap((s) => s.hosts))].sort().join('\n')}\n`;
}
