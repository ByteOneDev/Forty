import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Progress } from '@shared/course';
import { normalizeProgress } from '@shared/progress';

export async function loadProgress(file: string): Promise<Progress> {
  try {
    return normalizeProgress(JSON.parse(await readFile(file, 'utf8')));
  } catch {
    return normalizeProgress(undefined);
  }
}

export async function saveProgress(file: string, p: Progress): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  // Unique temp name: two saves can never write the same temp file.
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, JSON.stringify(normalizeProgress(p), null, 2), 'utf8');
  await rename(tmp, file);
}
