import { mkdtempSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { loadBlocklist } from './blocklist';
import { SYSTEM_PATHS, checkUser, systemPrivileged } from './privileged';
import { GuardService } from './service';
import { makeTestGuard } from './test-mode';

/** Test mode when FORTY_GUARD_TEST_ROOT is set, or when hidden (automated runs): never the real Mac. */
export function guardMode(env: NodeJS.ProcessEnv, hidden: boolean): { test: string } | { test: null } {
  if (env.FORTY_GUARD_TEST_ROOT) return { test: env.FORTY_GUARD_TEST_ROOT };
  if (hidden) return { test: mkdtempSync(join(tmpdir(), 'forty-guard-')) };
  return { test: null };
}

export async function createGuard(opts: {
  env: NodeJS.ProcessEnv; hidden: boolean; contentRoot: string; resourcesDir: string;
  userData: string; pid: number;
  /** Touch ID from Electron; never used in test mode. */
  verifyUser?: (reason: string) => Promise<boolean>;
}): Promise<GuardService> {
  const blocklist = await loadBlocklist(opts.contentRoot);
  const shipped = join(opts.resourcesDir, 'forty-guard.sh');
  const mode = guardMode(opts.env, opts.hidden);
  const system = mode.test === null
    ? { paths: SYSTEM_PATHS, priv: systemPrivileged(), bundledHelper: shipped }
    : await makeTestGuard(mode.test, { source: shipped });
  return new GuardService({
    paths: system.paths,
    priv: system.priv,
    bundledHelper: system.bundledHelper,
    blocklist,
    user: checkUser(userInfo().username),
    pid: opts.pid,
    now: () => Date.now(),
    verifyUser: mode.test === null ? opts.verifyUser : undefined,
  });
}
