import { execFile, spawn } from 'node:child_process';
import { chmod, cp, lstat, mkdir, mkdtemp, readFile, readlink, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { CheckItem, CheckReport, FileExpect, MissionTest, SetupFile } from '@shared/course';
import { exactEntry } from './fs-exact';

const OUTPUT_CAP = 64 * 1024;
const SHOW_CAP = 2000;
const DEFAULT_TIMEOUT = 5000;
const SAFE_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';

type Kind = 'file' | 'dir' | 'symlink';
const KIND_WORD: Record<Kind, string> = { file: 'fichier', dir: 'dossier', symlink: 'lien' };

/** A raw value for the « Détail » box, short enough to read. */
function show(v: string): string {
  const s = JSON.stringify(v);
  return s.length > SHOW_CAP ? `${s.slice(0, SHOW_CAP)}… (coupé)` : s;
}

function rawDiff(expected: string, actual: string): string {
  return `Attendu : ${show(expected)}\nReçu : ${show(actual)}`;
}

/** Plain-French sentence for two texts that differ; `where` names the text. */
function textMessage(expected: string, actual: string, where: string, fallback: string): string {
  if (actual + '\n' === expected) return `Il manque un retour à la ligne à la fin de ${where}.`;
  if (actual === expected + '\n') return `Il y a un retour à la ligne en trop à la fin de ${where}.`;
  return fallback;
}

function modeString(kind: Kind, bits: number): string {
  const prefix = kind === 'dir' ? 'd' : kind === 'symlink' ? 'l' : '-';
  let s = prefix;
  for (const shift of [6, 3, 0]) {
    const b = (bits >> shift) & 7;
    s += (b & 4 ? 'r' : '-') + (b & 2 ? 'w' : '-') + (b & 1 ? 'x' : '-');
  }
  return s;
}

const pad = (n: number) => String(n).padStart(2, '0');
function localMinute(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function frenchDate(minute: string): string {
  const [date, time] = minute.split('T');
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y} à ${time}`;
}

const missingMsg = (name: string) => `Je ne trouve pas \`${name}\` dans le dossier de la mission.`;
const caseMsg = (actual: string, expected: string) =>
  `Ton fichier s'appelle \`${actual}\`, mais il doit s'appeler \`${expected}\` : les majuscules comptent.`;

type Lookup = { ok: true; full: string } | { ok: false; message: string; missing: boolean };

/** Resolves `rel` inside `dir`, one exact name at a time. */
async function lookup(dir: string, rel: string): Promise<Lookup> {
  let current = dir;
  for (const seg of rel.split('/').filter(Boolean)) {
    const r = await exactEntry(current, seg);
    if (r.found === 'case') return { ok: false, missing: true, message: caseMsg(r.actual, seg) };
    if (r.found === 'none') return { ok: false, missing: true, message: missingMsg(rel) };
    current = join(current, seg);
  }
  return { ok: true, full: current };
}

/** Returns null when the file matches, or the failure. */
async function checkFile(dir: string, e: FileExpect): Promise<Omit<CheckItem, 'name' | 'ok'> | null> {
  const p = e.path;
  const found = await lookup(dir, p);
  if (e.exists === false) return found.ok ? { message: `\`${p}\` ne devrait pas exister.` } : null;
  if (!found.ok) return { message: found.message };
  const st = await lstat(found.full);
  const kind: Kind = st.isSymbolicLink() ? 'symlink' : st.isDirectory() ? 'dir' : 'file';
  const wanted: Kind | undefined = e.type ?? (e.content !== undefined || e.size !== undefined ? 'file' : undefined);
  if (wanted && wanted !== kind) {
    return { message: `\`${p}\` doit être un ${KIND_WORD[wanted]}, pas un ${KIND_WORD[kind]}.` };
  }
  if (e.linkTarget !== undefined) {
    if (kind !== 'symlink') return { message: `\`${p}\` doit être un lien, pas un ${KIND_WORD[kind]}.` };
    const target = await readlink(found.full);
    if (target !== e.linkTarget) {
      return { message: `Le lien \`${p}\` pointe vers \`${target}\`, il doit pointer vers \`${e.linkTarget}\`.` };
    }
  }
  if (e.mode !== undefined) {
    const want = parseInt(e.mode, 8);
    const have = st.mode & 0o777;
    if (have !== want) {
      return { message: `Les droits de \`${p}\` sont \`${modeString(kind, have)}\`, il faut \`${modeString(kind, want)}\`.` };
    }
  }
  if (e.size !== undefined && st.size !== e.size) {
    return { message: `\`${p}\` fait ${st.size} octets, il en faut ${e.size}.` };
  }
  if (e.mtime !== undefined) {
    const have = localMinute(st.mtime);
    if (have !== e.mtime) {
      return { message: `La date de \`${p}\` est le ${frenchDate(have)}, il faut le ${frenchDate(e.mtime)}.` };
    }
  }
  if (e.content !== undefined) {
    const text = await readFile(found.full, 'utf8');
    if (text !== e.content) {
      return {
        message: textMessage(e.content, text, `\`${p}\``, `Le contenu de \`${p}\` n'est pas le bon.`),
        detail: rawDiff(e.content, text),
      };
    }
  }
  return null;
}

interface RunOutput { stdout: string; stderr: string; code: number | null; timedOut: boolean }
interface RunSpec { cwd: string; env: Record<string, string>; stdin: string; timeoutMs: number }

function capped() {
  let text = '';
  let cut = false;
  return {
    add(chunk: Buffer) {
      if (text.length >= OUTPUT_CAP) { cut = true; return; }
      text += chunk.toString('utf8');
      if (text.length > OUTPUT_CAP) { text = text.slice(0, OUTPUT_CAP); cut = true; }
    },
    get value() { return cut ? `${text}… (coupé)` : text; },
    get raw() { return text; },
  };
}

function runBash(bash: string, args: string[], spec: RunSpec): Promise<RunOutput> {
  return new Promise((resolve) => {
    // Own process group, so a timeout also kills the children the script started.
    const child = spawn(bash, args, { cwd: spec.cwd, env: spec.env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const out = capped();
    const err = capped();
    let timedOut = false;
    let code: number | null = null;
    let finished = false;
    const killGroup = () => {
      try { if (child.pid) process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearTimeout(fallback);
      // Capped text for the student; the comparison uses the same capped text.
      resolve({ stdout: out.raw, stderr: err.value, code, timedOut });
    };
    let fallback: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup();
      fallback = setTimeout(finish, 1000);
    }, spec.timeoutMs);
    child.stdout.on('data', (c: Buffer) => out.add(c));
    child.stderr.on('data', (c: Buffer) => err.add(c));
    child.on('exit', (c) => {
      code = c;
      // Children left running in the background would keep the pipes open.
      killGroup();
      fallback ??= setTimeout(finish, 1000);
    });
    child.on('close', finish);
    child.on('error', (e) => {
      err.add(Buffer.from(String(e.message)));
      finish();
    });
    child.stdin.on('error', () => {});
    child.stdin.end(spec.stdin);
  });
}

type Failure = Omit<CheckItem, 'name' | 'ok'>;
type RunTest = Extract<MissionTest, { kind: 'script' | 'command' }>;

const PREPARE_MSG = "La préparation du test a échoué : ce n'est pas ta faute. Signale-le.";

/** A temp folder with `w` (cwd and HOME) and `bin` (fake commands, not visible from `w`). */
interface Sandbox { root: string; work: string; env: Record<string, string> }

/** Removes a temp folder even when a test made some of its folders read-only. */
async function discard(dir: string): Promise<void> {
  await new Promise<void>((done) => execFile('/bin/chmod', ['-R', 'u+rwX', dir], () => done()));
  await rm(dir, { recursive: true, force: true });
}

async function makeSandbox(t: RunTest): Promise<Sandbox> {
  const root = await mkdtemp(join(tmpdir(), 'forty-check-'));
  const work = join(root, 'w');
  const bin = join(root, 'bin');
  await mkdir(work);
  await mkdir(bin);
  for (const [name, body] of Object.entries(t.fakeCommands ?? {})) {
    await writeFile(join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
  }
  const env = { PATH: `${bin}:${SAFE_PATH}`, HOME: work, LANG: 'C', LC_ALL: 'C', ...(t.env ?? {}) };
  return { root, work, env };
}

/** « 2026-01-02T03:04 » in local time. */
function parseMinute(s: string): Date {
  const [d, hm] = s.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi] = hm.split(':').map(Number);
  return new Date(y, mo - 1, da, h, mi);
}

async function applySetup(work: string, setup: Record<string, SetupFile>): Promise<void> {
  const late: { full: string; mode?: string; mtime?: string }[] = [];
  for (const [rel, spec] of Object.entries(setup)) {
    const full = join(work, rel);
    const f = typeof spec === 'string' ? { content: spec } : spec;
    await mkdir(dirname(full), { recursive: true });
    if (f.link !== undefined) {
      await symlink(f.link, full);
      continue;
    }
    if (f.dir) await mkdir(full, { recursive: true });
    else await writeFile(full, f.content ?? '', 'utf8');
    late.push({ full, mode: f.mode, mtime: f.mtime });
  }
  // Modes and dates last, deepest first: making a file changes its folder's date.
  late.sort((a, b) => b.full.split('/').length - a.full.split('/').length);
  for (const { full, mode, mtime } of late) {
    if (mode !== undefined) await chmod(full, parseInt(mode, 8));
    if (mtime !== undefined) {
      const d = parseMinute(mtime);
      await utimes(full, d, d);
    }
  }
}

/** Builds the folder a test runs in: the student's files, the setup, then setupScript. */
async function prepare(dir: string, t: RunTest, files: string[], bash: string): Promise<Sandbox | Failure> {
  const box = await makeSandbox(t);
  try {
    for (const f of files) await cp(join(dir, f), join(box.work, f), { recursive: true, verbatimSymlinks: true });
    await applySetup(box.work, t.setup ?? {});
    if (t.setupScript !== undefined) {
      const r = await runBash(bash, ['-c', t.setupScript], { cwd: box.work, env: box.env, stdin: '', timeoutMs: t.timeoutMs ?? DEFAULT_TIMEOUT });
      if (r.timedOut || r.code !== 0) return await failed(box, r);
    }
    return box;
  } catch (e) {
    await discard(box.root);
    return { message: PREPARE_MSG, detail: String(e instanceof Error ? e.message : e) };
  }
}

async function failed(box: Sandbox, r: RunOutput): Promise<Failure> {
  await discard(box.root);
  return { message: PREPARE_MSG, detail: r.stderr || (r.timedOut ? 'Délai dépassé.' : `Code de sortie ${r.code ?? '?'}.`) };
}

const isBox = (x: Sandbox | Failure): x is Sandbox => 'root' in x;

function sameOutput(expected: string, actual: string, how: 'exact' | 'sorted-lines' | undefined): boolean {
  if (how !== 'sorted-lines') return expected === actual;
  const sort = (s: string) => s.split('\n').sort().join('\n');
  return sort(expected) === sort(actual);
}

async function checkRun(dir: string, t: RunTest, bash: string): Promise<Failure | null> {
  const used = t.kind === 'script' ? [t.script] : t.uses;
  for (const name of used) {
    const found = await exactEntry(dir, name);
    if (found.found === 'case') return { message: caseMsg(found.actual, name) };
    if (found.found === 'none') return { message: missingMsg(name) };
  }
  const student = await prepare(dir, t, used, bash);
  if (!isBox(student)) return student;
  let ref: Sandbox | null = null;
  try {
    let expected = t.stdout;
    if (t.reference !== undefined) {
      const r = await prepare(dir, t, used, bash);
      if (!isBox(r)) return r;
      ref = r;
      const out = await runBash(bash, ['-c', t.reference], { cwd: r.work, env: r.env, stdin: t.stdin ?? '', timeoutMs: t.timeoutMs ?? DEFAULT_TIMEOUT });
      if (out.timedOut || out.code !== 0) return { message: PREPARE_MSG, detail: out.stderr || (out.timedOut ? 'Délai dépassé.' : `Code de sortie ${out.code ?? '?'}.`) };
      expected = out.stdout;
    }
    const argv = t.kind === 'script' ? [t.script, ...(t.args ?? [])] : ['-c', t.run];
    const timeoutMs = t.timeoutMs ?? DEFAULT_TIMEOUT;
    const r = await runBash(bash, argv, { cwd: student.work, env: student.env, stdin: t.stdin ?? '', timeoutMs });
    const errors = r.stderr ? `\nErreurs : ${show(r.stderr)}` : '';
    if (r.timedOut) {
      const s = Math.max(1, Math.round(timeoutMs / 1000));
      return {
        message: `Ton fichier tourne depuis plus de ${s} seconde(s) : il y a peut-être une boucle sans fin.`,
        detail: `Sortie (début) : ${show(r.stdout)}${errors}`,
      };
    }
    if (expected !== undefined && !sameOutput(expected, r.stdout, t.compare)) {
      return {
        message: textMessage(expected, r.stdout, 'ce que ton script affiche', "Ton script n'affiche pas ce qu'il faut."),
        detail: rawDiff(expected, r.stdout) + errors,
      };
    }
    if (t.exitCode !== undefined && r.code !== t.exitCode) {
      return { message: `Ton script se termine avec le code ${r.code ?? '?'} au lieu de ${t.exitCode}.`, detail: errors.trim() || undefined };
    }
    for (const e of t.files ?? []) {
      const bad = await checkFile(student.work, e);
      if (bad) return bad;
    }
    return null;
  } finally {
    await discard(student.root);
    if (ref) await discard(ref.root);
  }
}

const TAR = '/usr/bin/tar';
// `._name` entries are macOS metadata: never extracted, never counted.

function runTar(args: string[]): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    execFile(TAR, args, { env: { PATH: SAFE_PATH, LANG: 'C', LC_ALL: 'C' }, timeout: DEFAULT_TIMEOUT, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      resolve({ code: err ? ((err as { code?: number }).code ?? 1) || 1 : 0, stdout: String(stdout) });
    });
  });
}

/** Names as `tar -t` lists them, without `./`, trailing `/` and macOS `._` metadata entries. */
function tarNames(listing: string): string[] {
  return listing.split('\n')
    .map((n) => n.replace(/^(\.\/)+/, '').replace(/\/+$/, ''))
    .filter((n) => n !== '' && n !== '.' && !(n.split('/').pop() ?? '').startsWith('._'));
}

async function checkTar(dir: string, t: Extract<MissionTest, { kind: 'tar' }>): Promise<Failure | null> {
  const found = await exactEntry(dir, t.archive);
  if (found.found === 'case') return { message: caseMsg(found.actual, t.archive) };
  if (found.found === 'none') return { message: missingMsg(t.archive) };
  const archive = join(dir, t.archive);
  const root = await mkdtemp(join(tmpdir(), 'forty-check-'));
  try {
    const work = join(root, 'w');
    await mkdir(work);
    const notTar = { message: `\`${t.archive}\` n'est pas une archive tar que je peux ouvrir.` };
    if ((await runTar(['-xpf', archive, '--exclude', '._*', '--exclude', '*/._*', '-C', work])).code !== 0) return notTar;
    for (const e of t.entries) {
      const bad = await checkFile(work, e);
      if (bad) return bad;
    }
    if (t.only) {
      const listing = await runTar(['-tf', archive]);
      if (listing.code !== 0) return notTar;
      const allowed = new Set<string>();
      for (const e of t.entries) {
        const parts = e.path.split('/').filter(Boolean);
        for (let i = 1; i <= parts.length; i++) allowed.add(parts.slice(0, i).join('/'));
      }
      const extra = tarNames(listing.stdout).find((n) => !allowed.has(n));
      if (extra !== undefined) return { message: `L'archive contient \`${extra}\` en trop.` };
    }
    return null;
  } finally {
    await discard(root);
  }
}

/** Runs a mission's tests on the student's folder (« Vérifier », and the Moulinette per exercise). */
export async function runChecks(tests: MissionTest[], dir: string, opts: { bash?: string } = {}): Promise<CheckReport> {
  const bash = opts.bash ?? '/bin/bash';
  const items: CheckItem[] = [];
  for (const t of tests) {
    const bad = t.kind === 'file' ? await checkFile(dir, t.expect)
      : t.kind === 'tar' ? await checkTar(dir, t)
      : await checkRun(dir, t, bash);
    if (!bad) items.push({ name: t.name, ok: true });
    else {
      const item: CheckItem = { name: t.name, ok: false, ...bad };
      if (!item.detail) delete item.detail;
      if (t.hint) item.hint = t.hint;
      items.push(item);
    }
  }
  return { ok: items.every((i) => i.ok), items };
}
