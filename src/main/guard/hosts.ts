/** The lines around Forty's block in /etc/hosts. The root helper writes the same ones. */
export const BLOCK_BEGIN = '# >>> Forty: AI block >>>';
export const BLOCK_END = '# <<< Forty: AI block <<<';

export type HostsBlock = { state: 'none' } | { state: 'ok'; hosts: string[] } | { state: 'broken' };

export function readBlock(hostsText: string): HostsBlock {
  const lines = hostsText.split(/\r?\n/);
  const at = (marker: string) => lines.flatMap((l, i) => (l === marker ? [i] : []));
  const begins = at(BLOCK_BEGIN);
  const ends = at(BLOCK_END);
  if (begins.length === 0 && ends.length === 0) return { state: 'none' };
  if (begins.length !== 1 || ends.length !== 1 || ends[0] < begins[0]) return { state: 'broken' };
  const hosts = lines.slice(begins[0] + 1, ends[0])
    .map((l) => /^0\.0\.0\.0\s+(\S+)\s*$/.exec(l)?.[1])
    .filter((h): h is string => !!h);
  return { state: 'ok', hosts: [...new Set(hosts)].sort() };
}

/** off: no block; on: the block holds exactly these hosts; partial: damaged or another list. */
export function blockState(hostsText: string, expected: string[]): 'off' | 'on' | 'partial' {
  const b = readBlock(hostsText);
  if (b.state === 'none') return 'off';
  if (b.state === 'broken') return 'partial';
  const want = [...new Set(expected)].sort();
  return want.length === b.hosts.length && want.every((h, i) => h === b.hosts[i]) ? 'on' : 'partial';
}
