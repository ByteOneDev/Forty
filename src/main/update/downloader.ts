import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import type { UpdateInfo } from '@shared/types';
import { USER_AGENT, type FetchLike } from './checker';

export class CorruptDownloadError extends Error {
  constructor() {
    super('Le fichier téléchargé est abîmé. Réessaie plus tard.');
    this.name = 'CorruptDownloadError';
  }
}

/** Downloads the DMG to destDir, checking its SHA-256. Leaves nothing behind on failure. */
export async function downloadAndVerify(deps: { fetch: FetchLike }, info: UpdateInfo, destDir: string): Promise<string> {
  await mkdir(destDir, { recursive: true });
  const final = join(destDir, info.dmgName);
  const part = `${final}.part`;
  try {
    const res = await deps.fetch(info.dmgUrl, { headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const hash = createHash('sha256');
    const hasher = new Transform({
      transform(chunk, _enc, done) { hash.update(chunk); done(null, chunk); },
    });
    await pipeline(Readable.fromWeb(res.body as unknown as WebReadableStream), hasher, createWriteStream(part));
    if (hash.digest('hex') !== info.sha256.toLowerCase()) throw new CorruptDownloadError();
    await rename(part, final);
    return final;
  } catch (e) {
    await rm(part, { force: true });
    throw e;
  }
}
