import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Progress } from '@shared/course';
import { normalizeProgress } from '@shared/progress';

/**
 * Missing file → empty progress. Broken JSON → empty progress, the broken file is kept aside.
 * Any other read error is thrown: starting empty would erase real progress at the next save.
 */
export async function loadProgress(file: string): Promise<Progress> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return normalizeProgress(undefined);
    throw e;
  }
  try {
    return normalizeProgress(JSON.parse(text));
  } catch {
    await rename(file, `${file}.abime-${Date.now()}`).catch(() => {});
    return normalizeProgress(undefined);
  }
}

export async function saveProgress(file: string, p: Progress): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  // Unique temp name: two saves can never write the same temp file.
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(normalizeProgress(p), null, 2), 'utf8');
    await rename(tmp, file);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
}
