import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CorruptDownloadError, downloadAndVerify } from '../../src/main/update/downloader';
import type { UpdateInfo } from '../../src/shared/types';

const bytes = Buffer.from('fake dmg content '.repeat(1000));
const sha = createHash('sha256').update(bytes).digest('hex');
const info = (sha256: string): UpdateInfo => ({
  version: '0.2.0', notes: '', dmgName: 'Forty-0.2.0-arm64.dmg',
  dmgUrl: 'https://dl.example/Forty-0.2.0-arm64.dmg', sha256, pageUrl: '',
});
const tempDir = () => mkdtempSync(join(tmpdir(), 'forty-dl-'));
const okFetch = async () => new Response(bytes);

describe('downloadAndVerify', () => {
  it('saves the file when the checksum matches', async () => {
    const dir = tempDir();
    const path = await downloadAndVerify({ fetch: okFetch }, info(sha), dir);
    expect(path).toBe(join(dir, 'Forty-0.2.0-arm64.dmg'));
    expect(readFileSync(path).equals(bytes)).toBe(true);
    expect(readdirSync(dir)).toEqual(['Forty-0.2.0-arm64.dmg']);
  });

  it('deletes the file and explains when the checksum does not match', async () => {
    const dir = tempDir();
    const p = downloadAndVerify({ fetch: okFetch }, info('0'.repeat(64)), dir);
    await expect(p).rejects.toBeInstanceOf(CorruptDownloadError);
    await expect(p).rejects.toThrow('Le fichier téléchargé est abîmé. Réessaie plus tard.');
    expect(readdirSync(dir)).toEqual([]);
  });

  it('cleans up when the download breaks halfway', async () => {
    const dir = tempDir();
    const broken = async () => new Response(new ReadableStream({
      start(c) { c.enqueue(new Uint8Array(bytes.subarray(0, 100))); c.error(new Error('connection reset')); },
    }));
    await expect(downloadAndVerify({ fetch: broken }, info(sha), dir)).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });

  it('fails on an HTTP error', async () => {
    const dir = tempDir();
    await expect(downloadAndVerify({ fetch: async () => new Response('no', { status: 404 }) }, info(sha), dir)).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });
});
