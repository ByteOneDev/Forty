import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ContentError, findMission, findModule, loadCatalog, toPublic } from '../../src/main/course/content';

const FIXTURE = resolve('tests/fixtures/content');

/** Copies the fixture to a tmp dir and lets the test change one JSON file. */
function brokenCopy(file: string, change: (json: any) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'forty-content-'));
  cpSync(FIXTURE, dir, { recursive: true });
  const path = join(dir, file);
  const json = JSON.parse(readFileSync(path, 'utf8'));
  change(json);
  writeFileSync(path, JSON.stringify(json));
  return dir;
}

const EX00 = 'demo/demo00/ex00/mission.json';

describe('loadCatalog', () => {
  it('loads the fixture in order', async () => {
    const c = await loadCatalog(FIXTURE);
    expect(c.courses.map((x) => x.id)).toEqual(['demo', 'suite']);
    const demo = c.courses[0];
    expect(demo.title).toBe('Démo');
    expect(demo.modules.map((m) => m.id)).toEqual(['demo00', 'demo01']);
    expect(demo.modules[0].missions.map((m) => [m.id, m.points])).toEqual([['ex00', 50], ['ex01', 50]]);
    expect(demo.glossary.fichier).toBe('Une boîte qui garde du texte.');
    expect(c.courses[1].requires).toEqual(['demo']);
  });

  it('removes the tests from the public catalog', async () => {
    const pub = toPublic(await loadCatalog(FIXTURE));
    expect(JSON.stringify(pub)).not.toContain('"tests"');
    expect(pub.courses[0].modules[0].missions[0].rendu).toEqual(['z']);
  });

  const broken: [string, string, (j: any) => void][] = [
    ['points that do not sum to 100', 'demo/demo00/module.json', (j) => { j.missions[0].points = 40; }],
    ['2 hints', EX00, (j) => { j.hints = ['a', 'b']; }],
    ['6 steps', EX00, (j) => { j.steps = ['1', '2', '3', '4', '5', '6']; }],
    ['a rendu going up', EX00, (j) => { j.rendu = ['../x']; }],
    ['a hidden rendu', EX00, (j) => { j.rendu = ['.hidden']; }],
    ['an editorFile outside rendu', EX00, (j) => { j.editorFile = 'nope'; }],
    ['a script not in rendu', 'demo/demo00/ex01/mission.json', (j) => { j.tests[0].script = 'other.sh'; }],
    ['a file test outside rendu', EX00, (j) => { j.tests[0].expect.path = 'y'; }],
    ['no tests', EX00, (j) => { j.tests = []; }],
    ['an unknown glossary word', EX00, (j) => { j.steps[1] = 'Un [[inconnu]] ici.'; }],
    ['an unknown required course', 'suite/course.json', (j) => { j.requires = ['ghost']; }],
    ['a command using a file outside rendu', 'demo/demo00/ex01/mission.json', (j) => { j.tests.push({ kind: 'command', name: 'c', run: 'true', uses: ['other'] }); }],
    ['a command with empty uses', 'demo/demo00/ex01/mission.json', (j) => { j.tests.push({ kind: 'command', name: 'c', run: 'true', uses: [] }); }],
    ['both stdout and reference', 'demo/demo00/ex01/mission.json', (j) => { j.tests[0].stdout = 'a'; j.tests[0].reference = 'echo a'; }],
    ['a tar archive outside rendu', EX00, (j) => { j.tests.push({ kind: 'tar', name: 't', archive: 'p.tar', entries: [] }); }],
    ['[[constructor]] in a step', EX00, (j) => { j.steps[1] = 'Un [[constructor]] ici.'; }],
    ['two missions with the same id', 'demo/demo00/module.json', (j) => { j.missions[1].id = 'ex00'; }],
    ['a bad given name', EX00, (j) => { j.given = { '../x': 'y' }; }],
    ['a needsGit that is not a boolean', EX00, (j) => { j.needsGit = 'yes'; }],
    ['a bad mission id', 'demo/demo00/module.json', (j) => { j.missions[0].id = 'Ex00'; }],
  ];
  for (const [what, file, change] of broken) {
    it(`refuses ${what}`, async () => {
      const dir = brokenCopy(file, change);
      const err = await loadCatalog(dir).catch((e) => e);
      expect(err).toBeInstanceOf(ContentError);
      expect(err.message).toContain(file.split('/').slice(0, -1).join('/') || file);
    });
  }

  it('keeps needsGit when it is a boolean', async () => {
    const c = await loadCatalog(brokenCopy(EX00, (j) => { j.needsGit = true; }));
    expect(c.courses[0].modules[0].missions[0].needsGit).toBe(true);
    expect(toPublic(c).courses[0].modules[0].missions[0].needsGit).toBe(true);
    expect((await loadCatalog(FIXTURE)).courses[0].modules[0].missions[0]).not.toHaveProperty('needsGit');
  });

  it('refuses a file that is not JSON', async () => {
    const dir = brokenCopy(EX00, () => {});
    writeFileSync(join(dir, EX00), '{oops');
    const err = await loadCatalog(dir).catch((e) => e);
    expect(err).toBeInstanceOf(ContentError);
    expect(err.message).toContain('mission.json');
  });
});

describe('find', () => {
  it('finds missions and modules by ref only', async () => {
    const c = await loadCatalog(FIXTURE);
    expect(findMission(c, { course: 'demo', module: 'demo00', mission: 'ex01' })?.rendu).toEqual(['hello.sh']);
    expect(findMission(c, { course: 'demo', module: 'demo00', mission: 'ex09' })).toBeNull();
    expect(findMission(c, { course: 'demo', module: '..', mission: 'ex00' })).toBeNull();
    expect(findModule(c, { course: 'demo', module: 'demo01' })?.title).toBe('Démo 01');
    expect(findModule(c, { course: 'nope', module: 'demo01' })).toBeNull();
  });
});
