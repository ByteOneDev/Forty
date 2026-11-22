import { readdir } from 'node:fs/promises';

export type ExactResult = { found: 'exact' } | { found: 'case'; actual: string } | { found: 'none' };

/**
 * Looks for `name` in `dir` by its exact spelling. macOS disks ignore letter case,
 * so `access('z')` would succeed for a file named `Z`: only readdir tells them apart.
 */
export async function exactEntry(dir: string, name: string): Promise<ExactResult> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return { found: 'none' };
  }
  if (names.includes(name)) return { found: 'exact' };
  const lower = name.toLowerCase();
  const actual = names.find((n) => n.toLowerCase() === lower);
  return actual ? { found: 'case', actual } : { found: 'none' };
}
