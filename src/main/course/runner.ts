import { spawn } from 'node:child_process';
import { copyFile, lstat, mkdir, mkdtemp, readFile, readlink, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { CheckItem, CheckReport, FileExpect, MissionTest } from '@shared/course';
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

function runBash(bash: string, cwd: string, script: string, t: Extract<MissionTest, { kind: 'script' }>): Promise<RunOutput> {
  return new Promise((resolve) => {
    const env = { PATH: SAFE_PATH, HOME: cwd, LANG: 'C', LC_ALL: 'C', ...(t.env ?? {}) };
    // Own process group, so a timeout also kills the children the script started.
    const child = spawn(bash, [script, ...(t.args ?? [])], { cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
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
    }, t.timeoutMs ?? DEFAULT_TIMEOUT);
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
    child.stdin.end(t.stdin ?? '');
  });
}

async function checkScript(dir: string, t: Extract<MissionTest, { kind: 'script' }>, bash: string): Promise<Omit<CheckItem, 'name' | 'ok'> | null> {
  const found = await exactEntry(dir, t.script);
  if (found.found === 'case') return { message: caseMsg(found.actual, t.script) };
  if (found.found === 'none') return { message: missingMsg(t.script) };
  const tmp = await mkdtemp(join(tmpdir(), 'forty-check-'));
  try {
    await copyFile(join(dir, t.script), join(tmp, t.script));
    for (const [rel, content] of Object.entries(t.setup ?? {})) {
      await mkdir(dirname(join(tmp, rel)), { recursive: true });
      await writeFile(join(tmp, rel), content, 'utf8');
    }
    const r = await runBash(bash, tmp, t.script, t);
    const errors = r.stderr ? `\nErreurs : ${show(r.stderr)}` : '';
    if (r.timedOut) {
      const s = Math.max(1, Math.round((t.timeoutMs ?? DEFAULT_TIMEOUT) / 1000));
      return {
        message: `Ton script tourne depuis plus de ${s} secondes : il y a peut-être une boucle sans fin.`,
        detail: `Sortie (début) : ${show(r.stdout)}${errors}`,
      };
    }
    if (t.stdout !== undefined && r.stdout !== t.stdout) {
      return {
        message: textMessage(t.stdout, r.stdout, 'ce que ton script affiche', "Ton script n'affiche pas ce qu'il faut."),
        detail: rawDiff(t.stdout, r.stdout) + errors,
      };
    }
    if (t.exitCode !== undefined && r.code !== t.exitCode) {
      return { message: `Ton script se termine avec le code ${r.code ?? '?'} au lieu de ${t.exitCode}.`, detail: errors.trim() || undefined };
    }
    for (const e of t.files ?? []) {
      const bad = await checkFile(tmp, e);
      if (bad) return bad;
    }
    return null;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

/** Runs a mission's tests on the student's folder (« Vérifier », and the Moulinette per exercise). */
export async function runChecks(tests: MissionTest[], dir: string, opts: { bash?: string } = {}): Promise<CheckReport> {
  const bash = opts.bash ?? '/bin/bash';
  const items: CheckItem[] = [];
  for (const t of tests) {
    const bad = t.kind === 'file' ? await checkFile(dir, t.expect) : await checkScript(dir, t, bash);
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
