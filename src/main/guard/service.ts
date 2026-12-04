import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Blocklist, GuardOutcome, GuardStatus } from '@shared/guard';
import { hostsListText } from './blocklist';
import { blockState } from './hosts';
import { CancelledError, NeedsPasswordError, type AdminJob, type GuardPaths, type Privileged } from './privileged';

export interface GuardDeps {
  paths: GuardPaths;
  priv: Privileged;
  /** the helper shipped with this Forty */
  bundledHelper: string;
  blocklist: Blocklist;
  user: string;
  /** Forty's main process id, watched during an exam */
  pid: number;
  now: () => number;
  /** Touch ID (or nothing): true when the Mac confirmed it is the user. */
  verifyUser?: (reason: string) => Promise<boolean>;
}

const MIN_EXAM_S = 10;
const MAX_EXAM_S = 28_800;

async function readText(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}

async function readBytes(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file);
  } catch {
    return null;
  }
}

/** Blocks the AI sites and cuts internet for exams, asking for the Mac password only when needed. */
export class GuardService {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly listText: string;

  constructor(private deps: GuardDeps) {
    this.listText = hostsListText(deps.blocklist);
  }

  async status(): Promise<GuardStatus> {
    const { paths, bundledHelper, blocklist } = this.deps;
    const [installed, shipped, list, hosts, until] = await Promise.all([
      readBytes(paths.helper), readFile(bundledHelper), readText(paths.list),
      readText(paths.hosts), readText(join(paths.state, 'until')),
    ]);
    // The sudoers file is root-only (mode 440): we can only see that it exists.
    const same = installed !== null && installed.equals(shipped) && list === this.listText && existsSync(paths.sudoers);
    const helper = installed === null ? 'missing' : same ? 'ready' : 'outdated';
    const end = until === null ? NaN : Number(until.trim().split(/\s+/)[0]);
    return {
      helper,
      aiBlock: blockState(hosts ?? '', blocklist.services.flatMap((s) => s.hosts)),
      examUntil: Number.isFinite(end) ? new Date(end * 1000).toISOString() : null,
      services: blocklist.services.map((s) => s.name),
    };
  }

  enable(): Promise<GuardOutcome> {
    return this.serial(() => this.act(['block'],
      "C'est fait : les sites d'IA sont bloqués ✓ Redémarre ton navigateur pour que ça marche partout."));
  }

  disable(): Promise<GuardOutcome> {
    return this.serial(async () => {
      const st = await this.status();
      if (st.examUntil) return { ok: false, message: 'Pas pendant un examen.', status: st };
      // Always behind Touch ID or the password: removing the block must be a choice.
      const { priv, verifyUser } = this.deps;
      return this.attempt(async () => {
        if (st.helper !== 'ready') return priv.runAsAdmin({ install: await this.installJob(), args: ['unblock'] });
        if (verifyUser && (await verifyUser("enlever le blocage des sites d'IA"))) {
          try {
            return await priv.run(['unblock']);
          } catch (e) {
            if (!(e instanceof NeedsPasswordError)) throw e;
          }
        }
        await priv.runAsAdmin({ args: ['unblock'] });
      }, 'Le blocage est enlevé.');
    });
  }

  examStart(seconds: number): Promise<GuardOutcome> {
    return this.serial(async () => {
      if (!Number.isInteger(seconds) || seconds < MIN_EXAM_S || seconds > MAX_EXAM_S) {
        return { ok: false, message: 'Durée invalide.', status: await this.status() };
      }
      return this.act(['exam-start', String(seconds), String(this.deps.pid)], 'Internet est coupé.');
    });
  }

  examStop(): Promise<GuardOutcome> {
    return this.serial(() => this.act(['exam-stop'], 'Internet est revenu ✓'));
  }

  /** At launch: an exam left from before (crash) is stopped. Null when there was none. */
  async startup(): Promise<GuardOutcome | null> {
    if (!(await this.status()).examUntil) return null;
    return this.examStop();
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** What root installs: the helper with the hash it must have, and the host names themselves. */
  private async installJob(): Promise<NonNullable<AdminJob['install']>> {
    const bytes = await readFile(this.deps.bundledHelper);
    return {
      helperBase64: bytes.toString('base64'),
      helperSha256: createHash('sha256').update(bytes).digest('hex'),
      hosts: this.listText.trimEnd().split('\n'),
      user: this.deps.user,
    };
  }

  /** sudo -n when the helper is installed; otherwise (or if sudo says no) the password dialog. */
  private async act(args: string[], okMessage: string): Promise<GuardOutcome> {
    const { priv } = this.deps;
    const ready = (await this.status()).helper === 'ready';
    return this.attempt(async () => {
      if (!ready) return priv.runAsAdmin({ install: await this.installJob(), args });
      try {
        await priv.run(args);
      } catch (e) {
        if (!(e instanceof NeedsPasswordError)) throw e;
        await priv.runAsAdmin({ args });
      }
    }, okMessage);
  }

  private async attempt(fn: () => Promise<void>, okMessage: string): Promise<GuardOutcome> {
    let ok = true;
    let message = okMessage;
    try {
      await fn();
    } catch (e) {
      ok = false;
      message = e instanceof CancelledError ? "Tu as annulé : rien n'a changé."
        : `Ça n'a pas marché : ${e instanceof Error ? e.message : String(e)}`;
    }
    return { ok, message, status: await this.status() };
  }
}
