import { execFile } from 'node:child_process';
import { dirname } from 'node:path';
import { HOST_RE } from './blocklist';

/** Where the guard lives on the Mac (or in a temp folder, in test mode). */
export interface GuardPaths {
  hosts: string;
  helper: string;
  list: string;
  sudoers: string;
  state: string;
}

export const SYSTEM_PATHS: GuardPaths = {
  hosts: '/etc/hosts',
  helper: '/Library/PrivilegedHelperTools/forty-guard',
  list: '/Library/PrivilegedHelperTools/forty-guard.hosts',
  sudoers: '/etc/sudoers.d/forty-guard',
  // Emptied by macOS at every boot, like the pf rules.
  state: '/var/run/forty-guard',
};

export const ADMIN_PROMPT = "Forty a besoin de ton mot de passe pour protéger tes séances (blocage des sites d'IA).";

/** sudo wants a password: the rule is missing or does not cover this command. */
export class NeedsPasswordError extends Error {}
/** The user closed the macOS password dialog. */
export class CancelledError extends Error {}
/** The helper (or the system) said no; the message is the helper's French sentence. */
export class GuardError extends Error {}

export interface AdminJob {
  /**
   * Install first: the helper (carried inside the script as base64, checked against
   * its SHA-256), the host list (written by root itself) and the sudoers rule.
   */
  install?: { helperBase64: string; helperSha256: string; hosts: string[]; user: string };
  /** then run the installed helper with these arguments (none = install only) */
  args: string[];
}

export interface Privileged {
  /** sudo -n <helper> …args. Rejects NeedsPasswordError when sudo wants a password. */
  run(args: string[]): Promise<void>;
  /** one macOS password dialog. Rejects CancelledError when the user cancels. */
  runAsAdmin(job: AdminJob): Promise<void>;
}

export function shQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

export function appleScriptString(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function checkUser(user: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(user)) throw new Error(`nom d'utilisateur inattendu : ${JSON.stringify(user)}`);
  return user;
}

/** Lets this user run block, exam-start and exam-stop without a password. Never unblock. */
export function sudoersRule(user: string, helper: string): string {
  checkUser(user);
  if (!/^[A-Za-z0-9/._-]+$/.test(helper)) throw new Error(`chemin inattendu pour sudoers : ${helper}`);
  return `${user} ALL=(root) NOPASSWD: ${helper} block, ${helper} unblock, ${helper} exam-start *, ${helper} exam-stop`;
}

/** The shell script run as root behind the password dialog. */
export function adminShell(job: AdminJob, paths: GuardPaths): string {
  const q = shQuote;
  const lines = ['set -e'];
  if (job.install) {
    const { helperBase64, helperSha256, hosts, user } = job.install;
    if (!/^[0-9a-f]{64}$/.test(helperSha256)) throw new Error('empreinte du helper invalide');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(helperBase64)) throw new Error('helper invalide');
    if (!hosts.length || hosts.some((h) => !HOST_RE.test(h))) throw new Error('liste de sites invalide');
    // Root reads no file of the user: macOS protects folders like the Desktop even from root.
    // The helper travels inside this script, is rebuilt in a root-only temp file and checked;
    // the list is written by root from checked names.
    lines.push(
      `/usr/bin/install -d -o root -g wheel -m 755 ${q(dirname(paths.helper))}`,
      'h=$(/usr/bin/mktemp /private/tmp/forty-guard.XXXXXX)',
      'l=$(/usr/bin/mktemp /private/tmp/forty-guard.XXXXXX)',
      's=$(/usr/bin/mktemp /private/tmp/forty-guard.XXXXXX)',
      `trap '/bin/rm -f "$h" "$l" "$s"' EXIT`,
      `/usr/bin/printf '%s' ${q(helperBase64)} | /usr/bin/base64 -D > "$h"`,
      `[ "$(/usr/bin/shasum -a 256 "$h" | /usr/bin/cut -d ' ' -f 1)" = ${q(helperSha256)} ] || { echo "Le fichier de Forty a changé pendant l'installation." >&2; exit 7; }`,
      `/usr/bin/install -o root -g wheel -m 755 "$h" ${q(paths.helper)}`,
      `printf '%s\\n' ${hosts.map(q).join(' ')} > "$l"`,
      `/usr/bin/install -o root -g wheel -m 644 "$l" ${q(paths.list)}`,
      `printf '%s\\n' ${q(sudoersRule(user, paths.helper))} > "$s"`,
      '/usr/sbin/visudo -cf "$s" >/dev/null',
      `/usr/bin/install -d -o root -g wheel -m 755 ${q(dirname(paths.sudoers))}`,
      `/usr/bin/install -o root -g wheel -m 440 "$s" ${q(paths.sudoers)}`,
    );
  }
  if (job.args.length) lines.push([paths.helper, ...job.args].map(q).join(' '));
  return lines.join('\n');
}

const lastLine = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean).pop();

export function sudoError(stderr: string): Error {
  if (/password is required|a terminal is required|not allowed to execute|may not run sudo/.test(stderr)) {
    return new NeedsPasswordError('sudo demande un mot de passe');
  }
  return new GuardError(lastLine(stderr) ?? 'erreur inconnue');
}

export function osascriptError(stderr: string): Error {
  if (stderr.includes('(-128)')) return new CancelledError('annulé');
  const m = /execution error: (.*) \(-?\d+\)\s*$/.exec(stderr.trim());
  return new GuardError(m ? m[1] : lastLine(stderr) ?? 'erreur inconnue');
}

/** execFile that rejects with mapError(stderr) when the command fails. */
export function runTool(
  file: string, args: string[], mapError: (stderr: string) => Error, timeout = 0,
): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout }, (err, _stdout, stderr) => {
      if (!err) return resolve();
      reject(mapError(String(stderr || err.message)));
    });
  });
}

/** The real Mac: sudo -n for the allowed verbs, the macOS password dialog for the rest. */
export function systemPrivileged(paths: GuardPaths = SYSTEM_PATHS): Privileged {
  return {
    run: (args) => runTool('/usr/bin/sudo', ['-n', paths.helper, ...args], sudoError, 30_000),
    runAsAdmin: (job) => runTool('/usr/bin/osascript', [
      '-e',
      `do shell script ${appleScriptString(adminShell(job, paths))} with prompt ${appleScriptString(ADMIN_PROMPT)} with administrator privileges`,
    ], osascriptError),
  };
}
