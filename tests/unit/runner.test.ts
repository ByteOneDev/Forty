import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FileExpect, MissionTest } from '@shared/course';
import { exactEntry } from '../../src/main/course/fs-exact';
import { runChecks } from '../../src/main/course/runner';

const tmp = () => mkdtempSync(join(tmpdir(), 'forty-run-'));
const fileTest = (expect: FileExpect): MissionTest => ({ kind: 'file', name: 'le fichier', expect, hint: 'Relis la consigne.' });
const scriptTest = (extra: Partial<Extract<MissionTest, { kind: 'script' }>> = {}): MissionTest =>
  ({ kind: 'script', name: 'le script', script: 's.sh', ...extra });
const withScript = (code: string) => {
  const d = tmp();
  writeFileSync(join(d, 's.sh'), code);
  return d;
};
const one = async (tests: MissionTest[], dir: string) => {
  const r = await runChecks(tests, dir);
  expect(r.items).toHaveLength(tests.length);
  return r.items[0];
};

describe('exactEntry', () => {
  it('tells exact names from case-only matches', async () => {
    const d = tmp();
    writeFileSync(join(d, 'Z'), '');
    expect(await exactEntry(d, 'Z')).toEqual({ found: 'exact' });
    expect(await exactEntry(d, 'z')).toEqual({ found: 'case', actual: 'Z' });
    expect(await exactEntry(d, 'y')).toEqual({ found: 'none' });
    expect(await exactEntry(join(d, 'nope'), 'y')).toEqual({ found: 'none' });
  });
});

describe('file checks', () => {
  it('accepts the right content', async () => {
    const d = tmp();
    writeFileSync(join(d, 'z'), 'Z\n');
    const r = await runChecks([fileTest({ path: 'z', content: 'Z\n' })], d);
    expect(r).toEqual({ ok: true, items: [{ name: 'le fichier', ok: true }] });
  });

  it('explains a name with the wrong case', async () => {
    const d = tmp();
    writeFileSync(join(d, 'Z'), 'Z\n');
    const item = await one([fileTest({ path: 'z', content: 'Z\n' })], d);
    expect(item.ok).toBe(false);
    expect(item.message).toBe("Ton fichier s'appelle `Z`, mais il doit s'appeler `z` : les majuscules comptent.");
    expect(item.hint).toBe('Relis la consigne.');
  });

  it('explains a missing file', async () => {
    const item = await one([fileTest({ path: 'z' })], tmp());
    expect(item.message).toBe('Je ne trouve pas `z` dans le dossier de la mission.');
  });

  it('explains a missing final newline, and an extra one', async () => {
    const d = tmp();
    writeFileSync(join(d, 'z'), 'Z');
    expect((await one([fileTest({ path: 'z', content: 'Z\n' })], d)).message)
      .toBe('Il manque un retour à la ligne à la fin de `z`.');
    writeFileSync(join(d, 'z'), 'Z\n\n');
    expect((await one([fileTest({ path: 'z', content: 'Z\n' })], d)).message)
      .toBe('Il y a un retour à la ligne en trop à la fin de `z`.');
  });

  it('explains other wrong content with the raw values in the detail', async () => {
    const d = tmp();
    writeFileSync(join(d, 'z'), 'A\n');
    const item = await one([fileTest({ path: 'z', content: 'Z\n' })], d);
    expect(item.message).toBe("Le contenu de `z` n'est pas le bon.");
    expect(item.detail).toContain('Attendu : "Z\\n"');
    expect(item.detail).toContain('Reçu : "A\\n"');
  });

  it('explains wrong permissions like ls does', async () => {
    const d = tmp();
    writeFileSync(join(d, 'z'), '');
    chmodSync(join(d, 'z'), 0o644);
    expect((await one([fileTest({ path: 'z', mode: '755' })], d)).message)
      .toBe('Les droits de `z` sont `-rw-r--r--`, il faut `-rwxr-xr-x`.');
  });

  it('explains a folder where a file is expected', async () => {
    const d = tmp();
    mkdirSync(join(d, 'z'));
    expect((await one([fileTest({ path: 'z', content: 'Z\n' })], d)).message)
      .toBe('`z` doit être un fichier, pas un dossier.');
  });

  it('explains a file that should not exist', async () => {
    const d = tmp();
    writeFileSync(join(d, 'z'), '');
    expect((await one([fileTest({ path: 'z', exists: false })], d)).message).toBe('`z` ne devrait pas exister.');
    expect((await one([fileTest({ path: 'y', exists: false })], d)).ok).toBe(true);
  });

  it('checks size, date and links', async () => {
    const d = tmp();
    writeFileSync(join(d, 'z'), 'abc');
    expect((await one([fileTest({ path: 'z', size: 40 })], d)).message).toBe('`z` fait 3 octets, il en faut 40.');
    const when = new Date(2026, 5, 1, 23, 42);
    utimesSync(join(d, 'z'), when, when);
    expect((await one([fileTest({ path: 'z', mtime: '2026-06-01T23:42' })], d)).ok).toBe(true);
    expect((await one([fileTest({ path: 'z', mtime: '2026-06-02T10:00' })], d)).message)
      .toBe('La date de `z` est le 01/06/2026 à 23:42, il faut le 02/06/2026 à 10:00.');
    symlinkSync('a', join(d, 'l'));
    expect((await one([fileTest({ path: 'l', linkTarget: 'b' })], d)).message)
      .toBe('Le lien `l` pointe vers `a`, il doit pointer vers `b`.');
    expect((await one([fileTest({ path: 'l', type: 'symlink', linkTarget: 'a' })], d)).ok).toBe(true);
  });

  it('finds nested paths with exact names', async () => {
    const d = tmp();
    mkdirSync(join(d, 'dos'));
    writeFileSync(join(d, 'dos', 'f'), 'x');
    expect((await one([fileTest({ path: 'dos/f', content: 'x' })], d)).ok).toBe(true);
    expect((await one([fileTest({ path: 'Dos/f' })], d)).message)
      .toBe("Ton fichier s'appelle `dos`, mais il doit s'appeler `Dos` : les majuscules comptent.");
  });
});

describe('script checks', () => {
  it('accepts the right output', async () => {
    const r = await runChecks([scriptTest({ stdout: 'Bonjour\n' })], withScript('echo Bonjour\n'));
    expect(r.ok).toBe(true);
  });

  it('explains a wrong output', async () => {
    const item = await one([scriptTest({ stdout: 'Bonjour\n' })], withScript('echo Salut\n'));
    expect(item.message).toBe("Ton script n'affiche pas ce qu'il faut.");
    expect(item.detail).toContain('"Salut\\n"');
  });

  it('explains a missing newline in the output', async () => {
    const item = await one([scriptTest({ stdout: 'Bonjour\n' })], withScript('printf Bonjour\n'));
    expect(item.message).toBe('Il manque un retour à la ligne à la fin de ce que ton script affiche.');
  });

  it('shows errors from bash in the detail', async () => {
    const item = await one([scriptTest({ stdout: 'x\n' })], withScript('nocommand_forty\n'));
    expect(item.detail).toContain('nocommand_forty');
  });

  it('explains a wrong exit code', async () => {
    const item = await one([scriptTest({ exitCode: 0 })], withScript('exit 3\n'));
    expect(item.message).toBe('Ton script se termine avec le code 3 au lieu de 0.');
  });

  it('passes stdin, arguments, env and setup files', async () => {
    expect((await runChecks([scriptTest({ stdin: 'abc', stdout: 'abc' })], withScript('cat\n'))).ok).toBe(true);
    expect((await runChecks([scriptTest({ setup: { 'in/x.txt': 'x' }, stdout: 'x' })], withScript('cat in/x.txt\n'))).ok).toBe(true);
    expect((await runChecks([scriptTest({ args: ['a', 'b c'], stdout: 'b c\n' })], withScript('echo "$2"\n'))).ok).toBe(true);
    expect((await runChecks([scriptTest({ env: { FT_USER: 'nours' }, stdout: 'nours\n' })], withScript('echo $FT_USER\n'))).ok).toBe(true);
  });

  it('runs in a temp copy and checks the files it makes there', async () => {
    const d = withScript('pwd > where\necho "$HOME" >> where\n');
    const r = await runChecks([scriptTest({ files: [{ path: 'where' }, { path: 'other', exists: false }] })], d);
    expect(r.ok).toBe(true);
    expect(existsSync(join(d, 'where'))).toBe(false);
  });

  it('finds the script by its exact name', async () => {
    const d = tmp();
    writeFileSync(join(d, 'Hello.sh'), 'echo hi\n');
    const item = await one([{ kind: 'script', name: 's', script: 'hello.sh', stdout: 'hi\n' }], d);
    expect(item.message).toBe("Ton fichier s'appelle `Hello.sh`, mais il doit s'appeler `hello.sh` : les majuscules comptent.");
  });

  it('stops an endless loop', async () => {
    const start = Date.now();
    const item = await one([scriptTest({ timeoutMs: 500, stdout: '' })], withScript('while true; do :; done\n'));
    expect(Date.now() - start).toBeLessThan(2000);
    expect(item.message).toBe('Ton script tourne depuis plus de 1 secondes : il y a peut-être une boucle sans fin.');
  });

  it('kills background children too', async () => {
    const start = Date.now();
    await runChecks([scriptTest({ timeoutMs: 500 })], withScript('sleep 37 &\nwait\n'));
    expect(Date.now() - start).toBeLessThan(2000);
    expect(spawnSync('pgrep', ['-f', 'sleep 37']).status).toBe(1);
  });

  it('kills children left behind by a script that ended', async () => {
    const start = Date.now();
    const r = await runChecks([scriptTest({ stdout: 'fini\n' })], withScript('sleep 38 &\necho fini\n'));
    expect(r.ok).toBe(true);
    expect(Date.now() - start).toBeLessThan(2000);
    expect(spawnSync('pgrep', ['-f', 'sleep 38']).status).toBe(1);
  });

  it('caps a flood of output', async () => {
    const item = await one([scriptTest({ timeoutMs: 500, stdout: '' })], withScript('yes\n'));
    expect(item.ok).toBe(false);
    expect((item.detail ?? '').length).toBeLessThanOrEqual(64 * 1024 + 200);
  });
});
