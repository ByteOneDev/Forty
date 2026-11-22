import { chmodSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EMPTY_PROGRESS } from '@shared/progress';
import { loadProgress, saveProgress } from '../../src/main/course/progress-store';

const tmp = () => mkdtempSync(join(tmpdir(), 'forty-progress-'));

describe('progress store', () => {
  it('starts empty without a file', async () => {
    expect(await loadProgress(join(tmp(), 'progress.json'))).toEqual(EMPTY_PROGRESS);
  });

  it('starts empty with a broken file, keeping a copy of it', async () => {
    const dir = tmp();
    const file = join(dir, 'progress.json');
    writeFileSync(file, '{oops');
    expect(await loadProgress(file)).toEqual(EMPTY_PROGRESS);
    const kept = readdirSync(dir).filter((n) => n.startsWith('progress.json.abime-'));
    expect(kept).toHaveLength(1);
    expect(readFileSync(join(dir, kept[0]), 'utf8')).toBe('{oops');
  });

  it('never resets the progress when the file cannot be read', async () => {
    const file = join(tmp(), 'progress.json');
    writeFileSync(file, JSON.stringify({ version: 1, missions: {}, modules: { 'a/b': { runs: [], validated: true } } }));
    chmodSync(file, 0o000);
    try {
      await expect(loadProgress(file)).rejects.toThrow();
    } finally {
      chmodSync(file, 0o644);
    }
  });

  it('saves and loads back, leaving no temp file', async () => {
    const dir = tmp();
    const file = join(dir, 'progress.json');
    const p = structuredClone(EMPTY_PROGRESS);
    p.missions['demo/demo00/ex00'] = { done: true, hintsShown: 2, steps: [0, 2] };
    await saveProgress(file, p);
    expect(await loadProgress(file)).toEqual(p);
    expect(readdirSync(dir)).toEqual(['progress.json']);
  });
});
