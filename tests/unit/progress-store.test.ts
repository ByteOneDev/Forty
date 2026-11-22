import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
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

  it('starts empty with a broken file', async () => {
    const file = join(tmp(), 'progress.json');
    writeFileSync(file, '{oops');
    expect(await loadProgress(file)).toEqual(EMPTY_PROGRESS);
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
