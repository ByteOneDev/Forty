import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import {
  CancelledError, GuardError, NeedsPasswordError, adminShell, runTool, sudoError, sudoersRule,
  type GuardPaths, type Privileged,
} from './privileged';

export interface TestOptions {
  /** pfctl does not load the anchor rules */
  pfBroken?: boolean;
  /** the main pf ruleset does not reference com.apple/* (another tool loaded its own) */
  mainNoAnchor?: boolean;
  /** `pfctl -E` takes 3 seconds */
  slowPfEnable?: boolean;
  /** a nohup that cannot detach, like macOS outside a console session */
  nohupBroken?: boolean;
  /** the helper source; default resources/guard/forty-guard.sh from the current folder */
  source?: string;
}

/**
 * Test mode: the same root helper, with its paths moved into `root` and fake
 * pfctl, dscacheutil and killall. Nothing touches the real Mac.
 */
export async function buildTestHelper(
  root: string,
  opts: TestOptions = {},
): Promise<{ helper: string; paths: GuardPaths }> {
  if (root.includes("'")) throw new Error(`test root must not contain a quote: ${root}`);
  const paths: GuardPaths = {
    hosts: join(root, 'etc', 'hosts'),
    helper: join(root, 'helper', 'forty-guard'),
    list: join(root, 'helper', 'forty-guard.hosts'),
    sudoers: join(root, 'sudoers', 'forty-guard'),
    state: join(root, 'run', 'forty-guard'),
  };
  for (const d of ['etc', 'helper', 'sudoers', 'bin', 'bundle']) await mkdir(join(root, d), { recursive: true });

  let text = await readFile(opts.source ?? resolve('resources/guard/forty-guard.sh'), 'utf8');
  const patch: [string, string][] = [
    ['HOSTS=/etc/hosts', `HOSTS='${paths.hosts}'`],
    ['LIST=/Library/PrivilegedHelperTools/forty-guard.hosts', `LIST='${paths.list}'`],
    ['STATE=/var/run/forty-guard', `STATE='${paths.state}'`],
    ['REQUIRE_ROOT=1', 'REQUIRE_ROOT=0'],
    ['PATH=/usr/sbin:/usr/bin:/sbin:/bin', `PATH='${join(root, 'bin')}':/usr/sbin:/usr/bin:/sbin:/bin`],
  ];
  for (const [from, to] of patch) {
    const lines = text.split('\n');
    const hits = lines.filter((l) => l === from).length;
    if (hits !== 1) throw new Error(`forty-guard.sh: expected the line "${from}" once, found it ${hits} times`);
    text = lines.map((l) => (l === from ? to : l)).join('\n');
  }
  const helper = join(root, 'bundle', 'forty-guard');
  await writeFile(helper, text);
  await chmod(helper, 0o755);

  const log = `echo "$(basename "$0") $*" >> '${join(root, 'calls.log')}'`;
  const fakes: Record<string, string> = {
    dscacheutil: '',
    killall: '',
    pfctl: `R='${root}'
case "$1" in
  -E) ${opts.slowPfEnable ? 'sleep 3; ' : ''}echo "pf enabled"; echo "Token : 4242" >&2; : > "$R/pf-enabled" ;;
  -X) rm -f "$R/pf-enabled" ;;
  -sr) ${opts.mainNoAnchor ? ':' : `echo 'scrub-anchor "com.apple/*" all fragment reassemble'; echo 'anchor "com.apple/*" all'`} ;;
  -si) if [ -f "$R/pf-enabled" ]; then echo "Status: Enabled"; else echo "Status: Disabled"; fi ;;
  -a)
    case "$3" in
      -f) ${opts.pfBroken ? ':' : 'cp "$4" "$R/pf-anchor"'} ;;
      -F) rm -f "$R/pf-anchor" ;;
      -sr) if [ -f "$R/pf-anchor" ]; then cat "$R/pf-anchor"; fi ;;
    esac ;;
esac`,
  };
  if (opts.nohupBroken) fakes.nohup = 'echo "nohup: can\'t detach from console: No such process" >&2\nexit 127';
  for (const [name, body] of Object.entries(fakes)) {
    const file = join(root, 'bin', name);
    await writeFile(file, `#!/bin/sh\n${log}\n${body}\nexit 0\n`);
    await chmod(file, 0o755);
  }
  if (!existsSync(paths.hosts)) await writeFile(paths.hosts, '127.0.0.1\tlocalhost\n::1\tlocalhost\n');
  return { helper, paths };
}

export interface TestGuard {
  paths: GuardPaths;
  /** the patched helper, standing for the one shipped with Forty */
  bundledHelper: string;
  priv: Privileged;
  /** every fake system tool call, e.g. "pfctl -X 4242" */
  calls(): Promise<string[]>;
}

/**
 * The guard in test mode. `run` behaves like `sudo -n` (refused until the rule is
 * "installed"), `runAsAdmin` like the password dialog (a file named `cancel` in root
 * makes it a cancel).
 */
export async function makeTestGuard(
  root: string,
  opts: TestOptions = {},
): Promise<TestGuard> {
  const { helper: bundledHelper, paths } = await buildTestHelper(root, opts);
  const exec = (args: string[]) => runTool('/bin/sh', [paths.helper, ...args], sudoError, 30_000);
  const priv: Privileged = {
    async run(args) {
      if (!existsSync(paths.sudoers) || !existsSync(paths.helper)) throw new NeedsPasswordError('sudo demande un mot de passe');
      // Like sudo: only the verbs the installed rule names.
      const rule = await readFile(paths.sudoers, 'utf8');
      if (!rule.includes(` ${paths.helper} ${args[0]}`)) throw new NeedsPasswordError('sudo demande un mot de passe');
      await exec(args);
    },
    async runAsAdmin(job) {
      if (existsSync(join(root, 'cancel'))) throw new CancelledError('annulé');
      if (job.install) {
        // Same checks as the real install script.
        const helperBytes = Buffer.from(job.install.helperBase64, 'base64');
        if (createHash('sha256').update(helperBytes).digest('hex') !== job.install.helperSha256) {
          throw new GuardError("Le fichier de Forty a changé pendant l'installation.");
        }
        adminShell(job, paths);
        await writeFile(paths.helper, helperBytes);
        await chmod(paths.helper, 0o755);
        await writeFile(paths.list, job.install.hosts.map((h) => `${h}\n`).join(''));
        await chmod(paths.list, 0o644);
        await writeFile(paths.sudoers, `${sudoersRule(job.install.user, paths.helper)}\n`);
      }
      if (job.args.length) {
        await exec(job.args).catch((e: unknown) => {
          throw e instanceof GuardError ? e : new GuardError(e instanceof Error ? e.message : String(e));
        });
      }
    },
  };
  const calls = async () => {
    const f = join(root, 'calls.log');
    return existsSync(f) ? (await readFile(f, 'utf8')).split('\n').filter(Boolean) : [];
  };
  return { paths, bundledHelper, priv, calls };
}
