import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ModuleFull } from '@shared/course';
import { findModule, loadCatalog } from '../../src/main/course/content';
import { gradeModule } from '../../src/main/course/moulinette';

let mod: ModuleFull;
beforeAll(async () => {
  const c = await loadCatalog(resolve('tests/fixtures/content'));
  mod = findModule(c, { course: 'demo', module: 'demo00' })!;
});

const NOW = new Date('2026-11-22T12:00:00.000Z');

/** A pushed folder: { 'ex00/z': 'Z\n', ... } */
function pushed(files: Record<string, string>): string {
  const d = mkdtempSync(join(tmpdir(), 'forty-pushed-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(join(d, rel, '..'), { recursive: true });
    writeFileSync(join(d, rel), content);
  }
  return d;
}
const RIGHT = { 'ex00/z': 'Z\n', 'ex01/hello.sh': 'echo Bonjour\n' };

describe('gradeModule', () => {
  it('gives 100 when everything is right', async () => {
    const r = await gradeModule(mod, 'Démo › Démo 00', pushed(RIGHT), NOW);
    expect(r.grade).toBe(100);
    expect(r.entries.map((e) => [e.mission, e.status, e.points])).toEqual([['ex00', 'ok', 50], ['ex01', 'ok', 50]]);
    expect(r.entries[0].simple).toBe('Bravo, tout est juste.');
    expect(r.raw).toContain('= Moulinette Forty — Démo › Démo 00 — 2026-11-22T12:00:00.000Z =');
    expect(r.raw).toContain('OK :D');
    expect(r.raw.trimEnd().split('\n').pop()).toMatch(/^= Note finale : 100\/100 =+$/);
  });

  it('counts the exercises before a failure', async () => {
    const r = await gradeModule(mod, 't', pushed({ ...RIGHT, 'ex01/hello.sh': 'echo Salut\n' }), NOW);
    expect(r.grade).toBe(50);
    expect(r.entries.map((e) => e.status)).toEqual(['ok', 'ko']);
    expect(r.entries[1].simple).toBe("Ton script n'affiche pas ce qu'il faut.");
    expect(r.raw).toContain('KO :(');
  });

  it('stops at the first failure', async () => {
    const r = await gradeModule(mod, 't', pushed({ ...RIGHT, 'ex00/z': 'A\n' }), NOW);
    expect(r.grade).toBe(0);
    expect(r.entries.map((e) => e.status)).toEqual(['ko', 'skipped']);
    expect(r.entries[1].simple).toBe('Pas corrigé : un exercice avant celui-ci est raté.');
    expect(r.raw).toContain('(pas corrigé)');
  });

  it('gives 0 to a folder that was not handed in', async () => {
    const r = await gradeModule(mod, 't', pushed({ 'ex01/hello.sh': 'echo Bonjour\n' }), NOW);
    expect(r.entries[0].simple).toBe("Tu n'as pas rendu le dossier `ex00`.");
  });

  it('refuses extra files', async () => {
    const r = await gradeModule(mod, 't', pushed({ ...RIGHT, 'ex00/notes.txt': 'x' }), NOW);
    expect(r.entries[0]).toMatchObject({ status: 'ko', points: 0 });
    expect(r.entries[0].simple).toBe('Il y a un fichier en trop dans `ex00` : `notes.txt`. La Moulinette refuse les fichiers en trop.');
  });

  it('tells Z from z even on a case-insensitive disk', async () => {
    const r = await gradeModule(mod, 't', pushed({ 'ex00/Z': 'Z\n', 'ex01/hello.sh': 'echo Bonjour\n' }), NOW);
    expect(r.entries[0].status).toBe('ko');
    expect(r.entries[0].simple).toBe('Il manque `z` dans `ex00`.');
  });

  it('pads mission headers to 60 characters', async () => {
    const r = await gradeModule(mod, 't', pushed(RIGHT), NOW);
    const headers = r.raw.split('\n').filter((l) => /^= ex\d\d /.test(l));
    expect(headers).toHaveLength(2);
    for (const h of headers) expect(h).toHaveLength(60);
  });
});
