# Forty — Plan 5 : l'anti-triche — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** no AI during Forty sessions. Forty blocks the AI sites on the whole Mac (in `/etc/hosts`), and can cut internet completely for an exam (macOS firewall `pf`). Internet always comes back.

**Architecture:** three layers.
- **A small root helper** (`resources/guard/forty-guard.sh`, POSIX `sh`). It is the only code that runs as root. It knows 4 verbs: `block`, `unblock`, `exam-start`, `exam-stop`. It is installed once in `/Library/PrivilegedHelperTools/` with a `sudoers` rule, so `block`, `exam-start` and `exam-stop` run later without a password (`sudo -n`). `unblock` always needs Touch ID or the password (see the 2026-12-04 change below). For an exam, the helper starts a **watchdog** that gives internet back at the deadline or as soon as Forty's process dies.
- **A main-process service** (`src/main/guard/`) that reads the state (files readable without root), decides between `sudo -n` and the macOS password dialog (`osascript … with administrator privileges`), and turns every result into a short French message.
- **The UI:** a badge in the top bar and two sections in Réglages (« Sites d'IA », « Internet pendant les examens »), with a 1-minute test of the internet cut and the « Rétablir internet » safety button.

Automated tests never touch the real Mac: a **test mode** (`FORTY_GUARD_TEST_ROOT`, and always when `FORTY_HIDDEN=1`) runs a copy of the same helper with its paths moved into a temp folder and fake `pfctl`, `dscacheutil`, `killall`.

**Tech Stack:** existing stack. System tools: `/bin/sh`, `/usr/bin/sudo`, `/usr/bin/osascript`, `/usr/sbin/visudo`, `/usr/bin/install`, `/sbin/pfctl`, `/usr/bin/dscacheutil`, `/usr/bin/killall`, `awk`, `grep`, `date`, `kill`. All ship with macOS.

**Spec:** `docs/superpowers/specs/2026-11-22-forty-ide-design.md` — §10 (anti-triche), §13 (activation needs the Mac password), §14.3 (the block survives updates; no update check during an exam), §2 anti-goals (no AI reachable during a session or an exam).

**Branch:** `plan-5-anti-triche`, cut from `main` (5187b9f, plans 1–4).

## Global Constraints

- **Commits:** signed with the repo-local identity `Forty`. Never push, merge or publish without the user's explicit OK.
- **The block is always on** (user's choice, 2026-11-29): once activated, it stays in `/etc/hosts` when Forty is closed, after a reboot and after an update. Only « Enlever le blocage » removes it, with the Mac password, and never during an exam.
- **Websites only, not the API addresses** (user's choice, 2026-11-29): the list blocks the chat sites (`chatgpt.com`, `claude.ai`, …) but no `api.*` or `console.*` address, so tools like Claude Code keep working on this Mac. This narrows spec §10 (« et leurs adresses d'API »).
- **Nothing but the helper runs as root.** The helper:
  - has fixed paths and a fixed `PATH=/usr/sbin:/usr/bin:/sbin:/bin`; it reads no environment variable;
  - reads the host list only from its root-owned copy, checks every line against the host-name pattern, and writes only `0.0.0.0 <host>` and `:: <host>` lines;
  - accepts only the 4 verbs plus its internal `watchdog` verb, with strictly checked arguments.
- **sudoers rule, exact form** (one line, `<user>` = `os.userInfo().username`, checked against `^[A-Za-z_][A-Za-z0-9_.-]*$`):
  `<user> ALL=(root) NOPASSWD: /Library/PrivilegedHelperTools/forty-guard block, /Library/PrivilegedHelperTools/forty-guard exam-start *, /Library/PrivilegedHelperTools/forty-guard exam-stop`
  It is checked with `visudo -cf` before it is installed. Since 2026-12-04, `unblock` is in it too, so that Forty can run it after a Touch ID check (see below).
- **System paths** (`SYSTEM_PATHS`):
  - `hosts`: `/etc/hosts`
  - `helper`: `/Library/PrivilegedHelperTools/forty-guard`
  - `list`: `/Library/PrivilegedHelperTools/forty-guard.hosts`
  - `sudoers`: `/etc/sudoers.d/forty-guard`
  - `state`: `/var/run/forty-guard` (emptied by macOS at every boot, like the `pf` rules)
- **Internet is always given back:** at the deadline, when Forty's process dies (crash, force quit), at Forty's next start, after a reboot, and with the « Rétablir internet » button. Exam length: 10 s to 28 800 s (8 h).
- **Tests never touch the real system.** No test, e2e or packaged run may call `sudo`, `osascript` or write outside a temp folder.
- **Copy (French, exact):**
  - Top bar: « 🛡 IA bloquée » (on), « Bloquer l'IA » (off), « 🛡 Blocage à mettre à jour » (partial), « 🌐 Internet coupé » (exam).
  - Section « Sites d'IA »: « Le blocage est actif ✓ » · « Le blocage est éteint. Les sites d'IA sont ouverts. » · « La liste des sites a changé. Mets le blocage à jour. » · buttons « Bloquer les sites d'IA », « Mettre à jour le blocage », « Enlever le blocage » · hint « macOS va te demander ton mot de passe. C'est la fenêtre officielle du Mac. » · details « Voir les sites bloqués ».
  - Section « Internet pendant les examens »: « Pendant un examen, Forty coupe internet. Il revient toujours à la fin, même si Forty plante. » · « Internet est coupé jusqu'à {HH:MM}. » · buttons « Essayer : couper internet 1 minute », « Rétablir internet ».
  - Results: « C'est fait : les sites d'IA sont bloqués ✓ Redémarre ton navigateur pour que ça marche partout. » · « Le blocage est enlevé. » · « Internet est coupé. » · « Internet est revenu ✓ » · « Tu as annulé : rien n'a changé. » · « Pas pendant un examen. » · « Durée invalide. » · « Ça n'a pas marché : {message} »
  - Password dialog text: « Forty a besoin de ton mot de passe pour protéger tes séances (blocage des sites d'IA). »
- **Out of scope:** the exam screen itself (plan 6 calls `examStart`/`examStop`); the first-launch welcome flow (plan 8). Here the invitation is the « Bloquer l'IA » button in the top bar.

## Review Focus

1. **A root helper that trusts user input.** Expected: a line in the list that is not a host name (`evil.com 1.2.3.4`, `../x`, empty, `*.ai`) makes `block` refuse with exit 6 and leaves `/etc/hosts` untouched; bad `exam-start` arguments exit 2. Tested in Task 2.
2. **A damaged `/etc/hosts` block** (BEGIN without END, two BEGINs, END first). Expected: the helper never deletes the user's other lines; it refuses with exit 4 and the file is unchanged; the UI shows « partial ». Tested in Tasks 2 and 3.
3. **Forty dies during an exam** (crash, `kill -9`). Expected: internet comes back within ~3 s, without Forty. Tested in Task 2 (watchdog, dead pid) and Task 6 (e2e `SIGKILL`).
4. **A test run that reaches the real Mac.** Expected: every automated launch is in test mode (hidden mode forces it), so `/etc/hosts`, `pf` and `sudo` are never touched. Tested in Task 5 (main picks test mode when hidden) and Task 6.
5. **The password dialog is cancelled, or `sudo -n` is refused** (rule missing, old macOS without `sudoers.d`). Expected: cancel → « Tu as annulé : rien n'a changé. » and nothing changes; refused `sudo -n` → Forty falls back to the password dialog. Tested in Task 4.

Not testable automatically, checked by the user in Task 7: the real `pf` anchor really cuts internet on this Mac, and browsers really honour `/etc/hosts`.

---

## File Structure

```
content/blocklist.json                  NEW  AI services and their host names
resources/guard/forty-guard.sh          NEW  the root helper (shipped in the app's Resources)
src/shared/guard.ts                     NEW  GuardStatus, GuardOutcome, Blocklist types
src/main/guard/blocklist.ts             NEW  loadBlocklist, hostsListText, HOST_RE
src/main/guard/hosts.ts                 NEW  block markers, readBlock, blockState
src/main/guard/privileged.ts            NEW  Privileged, errors, quoting, sudoersRule, adminShell, systemPrivileged
src/main/guard/test-mode.ts             NEW  makeTestGuard: patched helper copy + fake system tools
src/main/guard/service.ts               NEW  GuardService
src/main/guard/setup.ts                 NEW  guardMode, createGuard (test mode or the real Mac)
src/main/paths.ts                       + guardResourcesDir()
src/main/index.ts                       + guard service, IPC guard:*, startup cleanup, no update check during an exam
src/shared/types.ts                     + FortyApi.guard, IPC names
src/preload/index.ts                    + guard bridge
src/renderer/state/guard-context.tsx    NEW  GuardProvider, useGuard
src/renderer/components/GuardBadge.tsx  NEW  top-bar badge
src/renderer/components/GuardSection.tsx NEW the two Réglages sections
src/renderer/components/TopBar.tsx      + GuardBadge
src/renderer/components/SettingsDialog.tsx + GuardSection
src/renderer/App.tsx                    + GuardProvider
src/renderer/styles/global.css          + badge and section styles
electron-builder.yml                    + extraResources resources/guard → guard
tests/unit/blocklist.test.ts            NEW
tests/unit/guard-helper.test.ts         NEW
tests/unit/guard-privileged.test.ts     NEW
tests/unit/guard-service.test.ts        NEW
tests/unit/guard-setup.test.ts          NEW
tests/unit/guard-section.test.tsx       NEW
tests/unit/release-config.test.ts       + helper bundled
tests/e2e/guard.spec.ts                 NEW
tests/packaged/packaged.spec.ts         + helper present, badge shown
```

---

### Task 1: The blocklist

**Files:**
- Create: `content/blocklist.json`, `src/shared/guard.ts`, `src/main/guard/blocklist.ts`
- Test: `tests/unit/blocklist.test.ts`

**Interfaces:**
- Produces (`src/shared/guard.ts`):
  ```ts
  export interface BlockedService { name: string; hosts: string[] }
  export interface Blocklist { services: BlockedService[] }
  export interface GuardStatus {
    /** ready = the installed helper and list are the ones this Forty ships, and the sudoers rule exists */
    helper: 'missing' | 'outdated' | 'ready';
    /** partial = a Forty block exists in /etc/hosts but is damaged or holds another list */
    aiBlock: 'off' | 'on' | 'partial';
    /** internet is cut until this time (ISO), null when it is not cut */
    examUntil: string | null;
    services: string[];
  }
  export interface GuardOutcome { ok: boolean; message: string; status: GuardStatus }
  ```
- Produces (`src/main/guard/blocklist.ts`):
  - `HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/` (the helper uses the same pattern)
  - `parseBlocklist(raw: unknown): Blocklist` — throws `Error('blocklist: …')` on: not `{ services: [...] }`, empty services, a name that is not a non-empty string, empty `hosts`, a host that fails `HOST_RE`, a host listed twice anywhere.
  - `loadBlocklist(contentRoot: string): Promise<Blocklist>` — reads `<contentRoot>/blocklist.json`.
  - `hostsListText(b: Blocklist): string` — every host, sorted, one per line, ending with `\n`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/blocklist.test.ts`:
  - `the shipped list blocks the big AI services`: `loadBlocklist(resolve('content'))`; at least 10 services; the host set contains `chatgpt.com`, `chat.openai.com`, `claude.ai`, `gemini.google.com`, `copilot.microsoft.com`, `www.perplexity.ai`, `chat.mistral.ai`, `chat.deepseek.com`.
  - `the shipped list keeps the useful sites open`: none of `google.com`, `www.google.com`, `github.com`, `api.github.com`, `objects.githubusercontent.com`, `apple.com`, `developer.apple.com`, `stackoverflow.com`, `man7.org`, `developer.mozilla.org`, `huggingface.co`, `bing.com`, `www.bing.com`, `microsoft.com` is in it (Forty's updates use `api.github.com`).
  - `keeps the API addresses open` (user's choice): no host starts with `api.` or `console.`, and none of `api.anthropic.com`, `console.anthropic.com`, `platform.claude.com`, `statsig.anthropic.com`, `anthropic.com`, `api.openai.com`, `generativelanguage.googleapis.com`, `api.githubcopilot.com` is in it.
  - `refuses a broken list`: `parseBlocklist` throws for `null`, `{ services: [] }`, `{ services: [{ name: '', hosts: ['a.com'] }] }`, `{ services: [{ name: 'X', hosts: [] }] }`, hosts `'Chat.com'`, `'*.ai'`, `'evil.com 1.2.3.4'`, `'localhost'`, `'a..com'`, and the same host in two services.
  - `writes one sorted host per line`: `hostsListText({ services: [{ name: 'B', hosts: ['b.ai', 'a.ai'] }, { name: 'C', hosts: ['c.ai'] }] })` is `'a.ai\nb.ai\nc.ai\n'`.

- [ ] **Step 2: Run them to see them fail**
  Run: `npx vitest run tests/unit/blocklist.test.ts`
  Expected: FAIL (module `src/main/guard/blocklist` not found).

- [ ] **Step 3: Write `content/blocklist.json`** — exactly these services and hosts (spec §16: the list is the constructor's choice):

  ```json
  { "services": [
    { "name": "ChatGPT", "hosts": ["chatgpt.com", "www.chatgpt.com", "chat.openai.com", "auth.openai.com", "cdn.oaistatic.com", "sora.com"] },
    { "name": "Claude", "hosts": ["claude.ai", "www.claude.ai"] },
    { "name": "Gemini", "hosts": ["gemini.google.com", "bard.google.com", "aistudio.google.com", "notebooklm.google.com"] },
    { "name": "Copilot", "hosts": ["copilot.microsoft.com", "copilot.cloud.microsoft"] },
    { "name": "Perplexity", "hosts": ["perplexity.ai", "www.perplexity.ai"] },
    { "name": "Mistral (Le Chat)", "hosts": ["chat.mistral.ai"] },
    { "name": "DeepSeek", "hosts": ["chat.deepseek.com"] },
    { "name": "Grok", "hosts": ["grok.com", "www.grok.com"] },
    { "name": "Meta AI", "hosts": ["meta.ai", "www.meta.ai"] },
    { "name": "Poe", "hosts": ["poe.com", "www.poe.com"] },
    { "name": "Phind", "hosts": ["phind.com", "www.phind.com"] },
    { "name": "You.com", "hosts": ["you.com", "www.you.com"] }
  ] }
  ```

- [ ] **Step 4: Write `src/shared/guard.ts` and `src/main/guard/blocklist.ts`** with the interfaces above.

- [ ] **Step 5: Run the tests**
  Run: `npx vitest run tests/unit/blocklist.test.ts && npm run typecheck`
  Expected: PASS, typecheck clean.

- [ ] **Step 6: Commit**
  ```bash
  git add content/blocklist.json src/shared/guard.ts src/main/guard/blocklist.ts tests/unit/blocklist.test.ts
  git commit -m "feat: the list of AI sites to block"
  ```

---

### Task 2: The root helper, its test mode and the hosts reader

**Files:**
- Create: `resources/guard/forty-guard.sh`, `src/main/guard/test-mode.ts` (only `buildTestHelper` here; Task 3 adds the rest), `src/main/guard/hosts.ts`
- Test: `tests/unit/guard-helper.test.ts`

**Interfaces:**
- Consumes: `HOST_RE`, `hostsListText` (Task 1).
- Produces (`src/main/guard/hosts.ts`):
  - `BLOCK_BEGIN = '# >>> Forty: AI block >>>'`, `BLOCK_END = '# <<< Forty: AI block <<<'`
  - `readBlock(hostsText: string): { state: 'none' } | { state: 'ok'; hosts: string[] } | { state: 'broken' }` — `ok` only when there is exactly one BEGIN line, then exactly one END line after it; `hosts` = the names on its `0.0.0.0 <name>` lines, sorted.
  - `blockState(hostsText: string, expected: string[]): 'off' | 'on' | 'partial'` — none → off; ok with the same set → on; otherwise partial.
- Produces (`src/main/guard/test-mode.ts`):
  - `buildTestHelper(root: string, opts?: { pfBroken?: boolean }): Promise<{ helper: string; paths: GuardPaths }>` — `GuardPaths` is defined in Task 3's `privileged.ts`; for this task declare it there already: `export interface GuardPaths { hosts: string; helper: string; list: string; sudoers: string; state: string }`.
  - It writes `<root>/bundle/forty-guard` (the patched copy, mode 755), `<root>/bin/{pfctl,dscacheutil,killall}` (fakes, mode 755) and, only if missing, `<root>/etc/hosts` = `'127.0.0.1\tlocalhost\n::1\tlocalhost\n'`. Returned `paths`: `hosts <root>/etc/hosts`, `helper <root>/helper/forty-guard`, `list <root>/helper/forty-guard.hosts`, `sudoers <root>/sudoers/forty-guard`, `state <root>/run/forty-guard`. It refuses a `root` that contains `'`.
  - Patching replaces these **exact lines** of the helper; it throws if one is not found exactly once:

    | line in `forty-guard.sh` | becomes |
    |---|---|
    | `HOSTS=/etc/hosts` | `HOSTS='<root>/etc/hosts'` |
    | `LIST=/Library/PrivilegedHelperTools/forty-guard.hosts` | `LIST='<root>/helper/forty-guard.hosts'` |
    | `STATE=/var/run/forty-guard` | `STATE='<root>/run/forty-guard'` |
    | `REQUIRE_ROOT=1` | `REQUIRE_ROOT=0` |
    | `PATH=/usr/sbin:/usr/bin:/sbin:/bin` | `PATH='<root>/bin':/usr/sbin:/usr/bin:/sbin:/bin` |

  - Fake tools append `"<tool> <args>"` to `<root>/calls.log`. Fake `pfctl`:
    - `-E` → prints `pf enabled` on stdout and `Token : 4242` on stderr, creates `<root>/pf-enabled`;
    - `-X <n>` → removes `<root>/pf-enabled`;
    - `-a <anchor> -f <file>` → copies `<file>` to `<root>/pf-anchor` (does nothing when `pfBroken`);
    - `-a <anchor> -F all` → removes `<root>/pf-anchor`;
    - `-a <anchor> -sr` → prints `<root>/pf-anchor` if it exists;
    - `-si` → `Status: Enabled` if `<root>/pf-enabled` exists, else `Status: Disabled`.

**The helper, `resources/guard/forty-guard.sh`** (`#!/bin/sh`, `set -eu`, `umask 022`). Its first lines are the 5 config lines above plus `ANCHOR=com.apple/forty` and `TICK=1`. Behaviour:
- `die <code> <message>`: message on stderr, exit with code. Root check first: if `REQUIRE_ROOT=1` and `id -u` ≠ 0 → `die 1 "Il faut être administrateur."`.
- `block`: the list file must exist, be non-empty, and every line must match the host pattern (`grep -Ev` with the same pattern as `HOST_RE`), else `die 6 "La liste des sites est abîmée."`. Check the hosts file with `awk`: BEGIN/END counts must be 0/0 or 1/1 with BEGIN before END, else `die 4 "Le fichier /etc/hosts a un bloc Forty abîmé. Enlève les lignes Forty à la main."`. Write `$HOSTS.forty-tmp` = the file without the old block, then the new block:
  ```
  # >>> Forty: AI block >>>
  # Added by Forty. To remove it: Forty > Reglages > Sites d'IA.
  0.0.0.0 <host>
  :: <host>
  …
  # <<< Forty: AI block <<<
  ```
  (a file without a final newline gets one before the block). `chmod 644`, `chown root:wheel` only when root, `mv` over `$HOSTS`. Then `dscacheutil -flushcache` and `killall -HUP mDNSResponder` (ignore their failure).
- `unblock`: if `$STATE/until` exists → `die 3 "Pas pendant un examen."`. Same damage check (exit 4). Remove the block the same way, flush DNS. No block → exit 0.
- `exam-start <seconds> <pid>`: exactly 2 arguments, both `^[0-9]+$`, `10 ≤ seconds ≤ 28800`, else `die 2 "Durée ou numéro invalide."`. If an exam is already on, run the stop part first. `mkdir -p $STATE` (755). Write `$STATE/pf.rules`:
  ```
  pass out quick on lo0 all
  pass out quick inet proto udp from any port 68 to any port 67
  block drop out quick all
  ```
  `pfctl -a "$ANCHOR" -f "$STATE/pf.rules"`; `pfctl -E`, take the number after `Token : ` from its combined output into `$STATE/token`. Check that `pfctl -a "$ANCHOR" -sr` contains `block drop out quick all` and `pfctl -si` contains `Status: Enabled`; if not, run the stop part and `die 5 "Le pare-feu n'a pas démarré."`. Write `$STATE/until` = `"<now + seconds> <pid>"` (epoch seconds). Start `nohup "$0" watchdog "<until> <pid>" </dev/null >/dev/null 2>&1 &` (no inherited input or output, so the caller does not wait for it).
- `exam-stop`: `pfctl -a "$ANCHOR" -F all` (ignore failure); if `$STATE/token` exists, `pfctl -X <token>` (ignore failure); remove `token`, `until`, `pf.rules`. Always exit 0.
- `watchdog "<until> <pid>"`: every `TICK` second: if `$STATE/until` no longer holds exactly this value → exit 0 (stopped or replaced); if now ≥ until, or `kill -0 <pid>` fails → run the stop part, exit 0.
- Any other verb → `die 2 "Commande inconnue."`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/guard-helper.test.ts`. A helper `sh(helper, ...args)` runs `/bin/sh <helper> <args>` and returns `{ code, stderr }`; each test gets a fresh `mkdtemp` root, calls `buildTestHelper(root)`, and writes the list file with `hostsListText` of a 2-service list (`a.ai`, `b.ai`).
  - `block adds one block and keeps the other lines`: run `block` twice; hosts file starts with the two localhost lines, contains `0.0.0.0 a.ai` and `:: a.ai` once each, one BEGIN, one END; `blockState(text, ['a.ai','b.ai'])` is `'on'`; `calls.log` has `dscacheutil -flushcache` and `killall -HUP mDNSResponder`.
  - `block works on a hosts file without a final newline`: hosts = `'127.0.0.1 localhost'` → after `block`, first line is `127.0.0.1 localhost` and the block follows on its own line.
  - `unblock removes only the block`: block, then unblock → the file is byte-identical to the original.
  - `refuses a damaged block and keeps the file` (Review Focus 2): for each of `BEGIN only`, `BEGIN BEGIN END`, `END BEGIN` → `block` exits 4, `unblock` exits 4, the file is unchanged, `readBlock` says `broken`, `blockState` says `partial`.
  - `refuses a bad list and keeps the file` (Review Focus 1): list lines `evil.com 1.2.3.4`, `*.ai`, `../x`, `A.AI`, and an empty list file → `block` exits 6, the file is unchanged.
  - `starts and stops the internet cut`: `exam-start 60 <process.pid>` → exit 0; `<root>/pf-anchor` contains `block drop out quick all`; `token` = `4242`; `until` = `<~now+60> <pid>`. Then `unblock` exits 3 with `Pas pendant un examen.`. Then `exam-stop` → `pf-anchor`, `pf-enabled`, `until`, `token` are gone and `calls.log` has `pfctl -X 4242`. `exam-stop` again exits 0.
  - `checks the exam arguments`: `exam-start` with `[]`, `['60']`, `['9', pid]`, `['28801', pid]`, `['abc', pid]`, `['60', '12x']`, `['60', pid, 'extra']` → exit 2, no `until` file.
  - `gives internet back when Forty dies` (Review Focus 3): spawn a child `sleep 2`, run `exam-start 60 <child pid>`, wait for the child to exit, then poll (≤ 5 s) until `until` and `pf-anchor` are gone.
  - `gives internet back at the deadline`: `exam-start 10 <process.pid>`; poll (≤ 15 s) until `until` and `pf-anchor` are gone. Timeout 20 s.
  - `a replaced exam stops the old watchdog`: `exam-start 10 <pid>`, then `exam-start 60 <pid>` → after 13 s the cut is still on (the old watchdog left on its own); then `exam-stop`. Timeout 20 s.
  - `stops and cleans up when pf does not start`: `buildTestHelper(root, { pfBroken: true })`, `exam-start 60 <pid>` → exit 5, no `until`, no `token`, no `pf-enabled`.
  - `refuses an unknown verb`: `nope` → exit 2.
  - `the real helper refuses to run without root`: run the unpatched `resources/guard/forty-guard.sh block` → exit 1, stderr `Il faut être administrateur.`.
  - `the real helper reads no environment`: the file has none of `${FORTY`, `$HOME`, `$TMPDIR`, `$USER`; its `PATH=` line is exactly `PATH=/usr/sbin:/usr/bin:/sbin:/bin`; it uses the same host pattern as `HOST_RE` (the test extracts `HOST_RE.source` without the `^…$` and checks the file contains it).

- [ ] **Step 2: Run them to see them fail**
  Run: `npx vitest run tests/unit/guard-helper.test.ts`
  Expected: FAIL (modules not found).

- [ ] **Step 3: Write `src/main/guard/hosts.ts`, the `GuardPaths` type in `src/main/guard/privileged.ts`, `buildTestHelper` and `resources/guard/forty-guard.sh`** as specified above.

- [ ] **Step 4: Run the tests** (outside Claude's sandbox: it blocks `/tmp` and signals)
  Run: `npx vitest run tests/unit/guard-helper.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add resources/guard/forty-guard.sh src/main/guard/hosts.ts src/main/guard/privileged.ts src/main/guard/test-mode.ts tests/unit/guard-helper.test.ts
  git commit -m "feat: the root helper that blocks AI sites and cuts internet for exams"
  ```

---

### Task 3: Running the helper: `sudo -n`, the password dialog, and the test runner

**Files:**
- Modify: `src/main/guard/privileged.ts`, `src/main/guard/test-mode.ts`
- Test: `tests/unit/guard-privileged.test.ts`

**Interfaces:**
- Consumes: `GuardPaths`, `buildTestHelper` (Task 2).
- Produces (`src/main/guard/privileged.ts`):
  ```ts
  export const SYSTEM_PATHS: GuardPaths; // values in Global Constraints
  export class NeedsPasswordError extends Error {}
  export class CancelledError extends Error {}
  export class GuardError extends Error {}   // message = the helper's French sentence
  export interface AdminJob {
    /** copy this helper and list into place and write the sudoers rule first */
    install?: { helper: string; list: string; user: string };
    /** then run the installed helper with these arguments (none = install only) */
    args: string[];
  }
  export interface Privileged {
    /** sudo -n <helper> …args. Rejects NeedsPasswordError when sudo wants a password. */
    run(args: string[]): Promise<void>;
    /** one macOS password dialog. Rejects CancelledError when the user cancels. */
    runAsAdmin(job: AdminJob): Promise<void>;
  }
  export function shQuote(s: string): string;            // 'it'\''s'
  export function appleScriptString(s: string): string;  // "…" with \ and " escaped
  export function checkUser(user: string): string;       // returns it, or throws
  export function sudoersRule(user: string, helper: string): string;
  export function adminShell(job: AdminJob, paths: GuardPaths): string;
  export function sudoError(stderr: string): Error;       // NeedsPasswordError or GuardError
  export function osascriptError(stderr: string): Error;  // CancelledError or GuardError
  export function systemPrivileged(paths?: GuardPaths): Privileged;
  export const ADMIN_PROMPT = "Forty a besoin de ton mot de passe pour protéger tes séances (blocage des sites d'IA).";
  ```
- Produces (`src/main/guard/test-mode.ts`):
  ```ts
  export interface TestGuard { paths: GuardPaths; bundledHelper: string; priv: Privileged; calls(): Promise<string[]> }
  export function makeTestGuard(root: string, opts?: { pfBroken?: boolean }): Promise<TestGuard>;
  ```
  `priv.run(args)`: if `paths.sudoers` does not exist → `NeedsPasswordError`; else `/bin/sh <paths.helper> …args`, errors through `sudoError`. `priv.runAsAdmin(job)`: if `<root>/cancel` exists → `CancelledError` (lets the e2e test a cancel); with `install`, copy `install.helper` → `paths.helper` (755) and `install.list` → `paths.list` (644), and write `sudoersRule(user, paths.helper)` to `paths.sudoers`; then, if `args` is not empty, `/bin/sh <paths.helper> …args`, errors through `sudoError` mapped to `GuardError` (never `NeedsPasswordError`). `bundledHelper` = the patched copy from `buildTestHelper`.

Rules for the system pieces:
- `sudoersRule` throws unless `helper` matches `^[A-Za-z0-9/._-]+$` (no space or sudoers special character). Output = the exact rule from Global Constraints.
- `adminShell(job, paths)`: lines joined by `\n`, first line `set -e`. With `install`, in this order:
  1. `/usr/bin/install -d -o root -g wheel -m 755 <dir of helper>`
  2. `/usr/bin/install -o root -g wheel -m 755 <install.helper> <paths.helper>`
  3. `/usr/bin/install -o root -g wheel -m 644 <install.list> <paths.list>`
  4. `tmp=$(/usr/bin/mktemp /private/tmp/forty-guard.XXXXXX)`
  5. `printf '%s\n' <rule> > "$tmp"`
  6. `/usr/sbin/visudo -cf "$tmp" >/dev/null`
  7. `/usr/bin/install -d -o root -g wheel -m 755 <dir of sudoers>`
  8. `/usr/bin/install -o root -g wheel -m 440 "$tmp" <paths.sudoers>`
  9. `/bin/rm -f "$tmp"`
  Then, if `args` is not empty: `<paths.helper> <args>`. Every path and argument goes through `shQuote`.
- `systemPrivileged`: `run` = `execFile('/usr/bin/sudo', ['-n', paths.helper, ...args], { timeout: 30_000 })`. `runAsAdmin` = `execFile('/usr/bin/osascript', ['-e', \`do shell script ${appleScriptString(adminShell(job, paths))} with prompt ${appleScriptString(ADMIN_PROMPT)} with administrator privileges\`])`, no timeout (the user may take time to type).
- `sudoError`: stderr matching `/password is required|a terminal is required|not allowed to execute|may not run sudo/` → `NeedsPasswordError`; else `GuardError(<last non-empty line>)`, or `GuardError('erreur inconnue')`.
- `osascriptError`: contains `(-128)` → `CancelledError`; matches `/execution error: (.*) \(-?\d+\)\s*$/` → `GuardError(<group 1>)`; else `GuardError(<last line>)`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/guard-privileged.test.ts`:
  - `quotes for the shell`: `shQuote("it's")` is `'it'\\''s'`; `shQuote('/Library/Application Support/x')` is `'/Library/Application Support/x'`. Running `/bin/sh -c "printf %s " + shQuote(s)` gives back `s` for `s` in `["a b", "it's", "$(id)", "a\\b", "\"q\""]`.
  - `quotes for AppleScript`: `appleScriptString('a "b" \\ c')` is `"a \\"b\\" \\\\ c"` (as a JS string literal: `'"a \\"b\\" \\\\ c"'`).
  - `writes the exact sudoers rule`: `sudoersRule('matthieu', SYSTEM_PATHS.helper)` equals the Global Constraints line with `<user>` = `matthieu`. Throws for helper `'/a b/x'`, and `checkUser` throws for `''`, `'a b'`, `'a,b'`, `'-x'`, `'ALL=(root)'`.
  - `installs in a safe order`: `adminShell({ install: { helper: '/App/forty-guard.sh', list: "/U/it's/list", user: 'm' }, args: ['block'] }, SYSTEM_PATHS)` — line 1 is `set -e`; the `visudo -cf` line comes before the `-m 440` line; contains `-m 755 '/App/forty-guard.sh' '/Library/PrivilegedHelperTools/forty-guard'`, `-m 644 '/U/it'\\''s/list'`; last line is `'/Library/PrivilegedHelperTools/forty-guard' 'block'`. `adminShell({ args: ['unblock'] }, SYSTEM_PATHS)` is exactly `"set -e\n'/Library/PrivilegedHelperTools/forty-guard' 'unblock'"`.
  - `the sudoers file the installer writes passes visudo`: write `sudoersRule('m', SYSTEM_PATHS.helper) + '\n'` to a temp file; `/usr/sbin/visudo -cf <file>` exits 0. (visudo checks a file without root.)
  - `maps sudo errors`: `sudoError('sudo: a password is required\n')` is a `NeedsPasswordError`; `sudoError('Pas pendant un examen.\n')` is a `GuardError` with that message.
  - `maps osascript errors`: `osascriptError('0:1: execution error: User canceled. (-128)\n')` is `CancelledError`; `osascriptError('0:1: execution error: Pas pendant un examen. (3)\n')` is `GuardError('Pas pendant un examen.')`.
  - `test runner: sudo -n needs the rule` (Review Focus 5): `makeTestGuard(root)`; `priv.run(['block'])` rejects `NeedsPasswordError`.
  - `test runner: installs then blocks in one admin job`: write a list file; `priv.runAsAdmin({ install: { helper: bundledHelper, list, user: 'm' }, args: ['block'] })` → `paths.helper` and `paths.list` exist with the same bytes as their sources, `paths.sudoers` holds the rule, hosts is `on`. Then `priv.run(['block'])` resolves.
  - `test runner: a cancel changes nothing`: create `<root>/cancel`; `runAsAdmin(...)` rejects `CancelledError`; hosts is unchanged and `paths.helper` does not exist.

- [ ] **Step 2: Run them to see them fail**
  Run: `npx vitest run tests/unit/guard-privileged.test.ts`
  Expected: FAIL (exports missing).

- [ ] **Step 3: Implement** `privileged.ts` and `makeTestGuard` as specified.

- [ ] **Step 4: Run the tests**
  Run: `npx vitest run tests/unit/guard-privileged.test.ts tests/unit/guard-helper.test.ts && npm run typecheck`
  Expected: PASS, typecheck clean.

- [ ] **Step 5: Commit**
  ```bash
  git add src/main/guard/privileged.ts src/main/guard/test-mode.ts tests/unit/guard-privileged.test.ts
  git commit -m "feat: run the helper with sudo -n or the macOS password dialog"
  ```

---

### Task 4: GuardService

**Files:**
- Create: `src/main/guard/service.ts`
- Test: `tests/unit/guard-service.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  ```ts
  export interface GuardDeps {
    paths: GuardPaths;
    priv: Privileged;
    /** the helper shipped with this Forty */
    bundledHelper: string;
    blocklist: Blocklist;
    /** folder for the list file given to the installer (userData/guard) */
    stageDir: string;
    user: string;
    /** Forty's main process id, watched during an exam */
    pid: number;
    now: () => number;
  }
  export class GuardService {
    constructor(deps: GuardDeps);
    status(): Promise<GuardStatus>;
    enable(): Promise<GuardOutcome>;
    disable(): Promise<GuardOutcome>;
    examStart(seconds: number): Promise<GuardOutcome>;
    examStop(): Promise<GuardOutcome>;
    /** at launch: an exam left from before (crash) is stopped; returns null when there was none */
    startup(): Promise<GuardOutcome | null>;
  }
  ```

Rules:
- `status()` reads only files (no root): `helper` = `ready` when `paths.helper` has the same bytes as `bundledHelper`, `paths.list` equals `hostsListText(blocklist)` and `paths.sudoers` exists; `outdated` when `paths.helper` exists but something differs; else `missing`. `aiBlock` = `blockState(<hosts file>, <list hosts>)`. `examUntil` = ISO of the first number in `<state>/until` × 1000, or null when the file is missing. `services` = the service names in order.
- One private `act(args, okMessage)`: if `helper` is `ready`, `priv.run(args)`, and on `NeedsPasswordError` `priv.runAsAdmin({ args })`; if not ready, write `<stageDir>/forty-guard.hosts` = `hostsListText(blocklist)` and `priv.runAsAdmin({ install: { helper: bundledHelper, list: <that file>, user }, args })`.
- `enable()` = `act(['block'], « C'est fait : les sites d'IA sont bloqués ✓ Redémarre ton navigateur pour que ça marche partout. »)`.
- `disable()`: exam on → `{ ok: false, message: 'Pas pendant un examen.' }` without calling anything. Else always `runAsAdmin` (the password is the point): `{ install: <as in act> only when helper is not ready, args: ['unblock'] }` → « Le blocage est enlevé. ».
- `examStart(seconds)`: not an integer in 10–28800 → `{ ok: false, message: 'Durée invalide.' }`. Else `act(['exam-start', String(seconds), String(pid)], 'Internet est coupé.')`.
- `examStop()` = `act(['exam-stop'], 'Internet est revenu ✓')`.
- Errors: `CancelledError` → « Tu as annulé : rien n'a changé. »; `GuardError(m)` → « Ça n'a pas marché : m »; anything else → « Ça n'a pas marché : <message> ». Every outcome carries a fresh `status()`.
- All five actions are serialised (one promise chain), so two clicks never run two helpers at once.

- [ ] **Step 1: Write the failing tests** in `tests/unit/guard-service.test.ts`. Each test: `makeTestGuard(root)`, a `spy` wrapper over `priv` that counts `run` and `runAsAdmin` calls, `new GuardService({ …, blocklist: <2-service list a.ai/b.ai>, stageDir: <tmp>, user: 'm', pid: process.pid, now: Date.now })`.
  - `starts with nothing`: status is `{ helper: 'missing', aiBlock: 'off', examUntil: null, services: ['A', 'B'] }`.
  - `enables with one password, then without`: `enable()` → ok, message starts with `C'est fait`, 1 `runAsAdmin` with `install`, status `ready`/`on`. Second `enable()` → 1 `run`, no new `runAsAdmin`.
  - `falls back to the password when sudo -n is refused` (Review Focus 5): enable once; then wrap `priv.run` so it rejects `NeedsPasswordError` → `enable()` is still ok and used 1 new `runAsAdmin` without `install`.
  - `disables only with the password`: enable, `disable()` → ok « Le blocage est enlevé. », went through `runAsAdmin` with `args: ['unblock']`, status `off`.
  - `never disables during an exam`: enable, `examStart(60)` → ok « Internet est coupé. », `examUntil` ≈ now + 60 s (± 3 s); `disable()` → `{ ok: false, message: 'Pas pendant un examen.' }`, no new privileged call, still `on`. `examStop()` → « Internet est revenu ✓ », `examUntil` null.
  - `refuses a bad exam length`: `examStart(9)`, `examStart(28801)`, `examStart(1.5)`, `examStart(NaN)` → « Durée invalide. », no privileged call.
  - `cleans up an exam left by a crash`: enable, `examStart(600)`, then a **new** `GuardService` on the same paths → `startup()` returns ok « Internet est revenu ✓ » and `examUntil` is null. With no exam, `startup()` returns null.
  - `asks again when the list changed`: enable with list A; new service with list A + `c.ai` → status `{ helper: 'outdated', aiBlock: 'partial' }`; `enable()` reinstalls (1 `runAsAdmin` with `install`) and status is `ready`/`on`, and the hosts file contains `0.0.0.0 c.ai`.
  - `a cancel changes nothing`: create `<root>/cancel`; `enable()` → `{ ok: false, message: "Tu as annulé : rien n'a changé." }`, status still `missing`/`off`.
  - `says what went wrong`: write a damaged block (BEGIN only) into the hosts file; `enable()` → ok false, message `Ça n'a pas marché : Le fichier /etc/hosts a un bloc Forty abîmé. Enlève les lignes Forty à la main.`; status `partial`.
  - `runs one action at a time`: fire `enable()` and `examStart(60)` without awaiting; a wrapped `priv` records start/end of each call; the calls never overlap.

- [ ] **Step 2: Run them to see them fail**
  Run: `npx vitest run tests/unit/guard-service.test.ts`
  Expected: FAIL (module not found).

- [ ] **Step 3: Implement `GuardService`.**

- [ ] **Step 4: Run the tests**
  Run: `npx vitest run tests/unit/guard-service.test.ts && npm run typecheck`
  Expected: PASS, typecheck clean.

- [ ] **Step 5: Commit**
  ```bash
  git add src/main/guard/service.ts tests/unit/guard-service.test.ts
  git commit -m "feat: GuardService decides when to ask for the password"
  ```

---

### Task 5: Wiring: main process, IPC, preload, packaging

**Files:**
- Modify: `src/main/paths.ts`, `src/main/index.ts`, `src/shared/types.ts`, `src/preload/index.ts`, `electron-builder.yml`, `tests/unit/release-config.test.ts`
- Create: `src/main/guard/setup.ts`
- Test: `tests/unit/guard-setup.test.ts`, `tests/unit/release-config.test.ts`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces:
  - `guardResourcesDir(): string` in `paths.ts` — packaged: `<resourcesPath>/guard`; else `../../resources/guard` from the built main (same pattern as `contentRoot`).
  - `src/main/guard/setup.ts`:
    ```ts
    /** test mode when FORTY_GUARD_TEST_ROOT is set, or when hidden (automated runs) */
    export function guardMode(env: NodeJS.ProcessEnv, hidden: boolean): { test: string } | { test: null };
    export function createGuard(opts: {
      env: NodeJS.ProcessEnv; hidden: boolean; contentRoot: string; resourcesDir: string;
      userData: string; pid: number;
    }): Promise<GuardService>;
    ```
    `guardMode`: `FORTY_GUARD_TEST_ROOT` set → that folder; else hidden → a new `mkdtemp(tmpdir()/forty-guard-)`; else `null`. `createGuard`: loads the blocklist; test mode → `makeTestGuard(root)` gives `paths`, `priv`, `bundledHelper`; system → `SYSTEM_PATHS`, `systemPrivileged()`, `<resourcesDir>/forty-guard.sh`. `stageDir` = `<userData>/guard`, `user` = `checkUser(os.userInfo().username)`.
  - `FortyApi.guard` in `src/shared/types.ts`:
    ```ts
    guard: {
      status(): Promise<GuardStatus>;
      enable(): Promise<GuardOutcome>;
      disable(): Promise<GuardOutcome>;
      examStart(seconds: number): Promise<GuardOutcome>;
      examStop(): Promise<GuardOutcome>;
    };
    ```
    IPC names: `guardStatus: 'guard:status'`, `guardEnable: 'guard:enable'`, `guardDisable: 'guard:disable'`, `guardExamStart: 'guard:examStart'`, `guardExamStop: 'guard:examStop'`.
- `index.ts`:
  - after `loadCatalog`, `createGuard(...)`; a failure (broken blocklist) is logged and the guard IPC rejects with its message, like `withCourse` — the rest of the app keeps working;
  - `void guard.startup()` once at launch (errors logged);
  - the 5 `guard:*` handlers through the existing `handle` (trusted main frame only); `guard:examStart` passes `Number(seconds)`;
  - `UpdateService.autoEnabled` becomes `settings.autoUpdateCheck && (await guard.status()).examUntil === null` (spec §14.3: never during an exam).
- `electron-builder.yml`: add to `extraResources`: `- from: resources/guard` / `to: guard`.

- [ ] **Step 1: Write the failing tests**
  - `tests/unit/guard-setup.test.ts`:
    - `automated runs never touch the real Mac` (Review Focus 4): `guardMode({}, true).test` is a folder under `tmpdir()`; `guardMode({ FORTY_GUARD_TEST_ROOT: '/x' }, false)` is `{ test: '/x' }`; `guardMode({}, false)` is `{ test: null }`.
    - `creates a test guard that works`: `createGuard({ env: { FORTY_GUARD_TEST_ROOT: root }, hidden: false, contentRoot: resolve('content'), resourcesDir: resolve('resources/guard'), userData: <tmp>, pid: process.pid })` → `status()` is `missing`/`off` with the shipped service names; `enable()` is ok and `<root>/etc/hosts` contains `0.0.0.0 chatgpt.com`.
  - `tests/unit/release-config.test.ts`: `bundles the guard helper with the app`: yml matches `/extraResources:[\s\S]*from: resources\/guard[\s\S]*to: guard/`, and `resources/guard/forty-guard.sh` starts with `#!/bin/sh`.

- [ ] **Step 2: Run them to see them fail**
  Run: `npx vitest run tests/unit/guard-setup.test.ts tests/unit/release-config.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement** `setup.ts`, `guardResourcesDir`, the types, the preload bridge (`guard: { status: () => ipcRenderer.invoke(IPC.guardStatus), … }`), the `index.ts` wiring and the yml entry.

- [ ] **Step 4: Run the tests and the build**
  Run: `npx vitest run && npm run typecheck && npm run build`
  Expected: all PASS, typecheck clean, build ok.

- [ ] **Step 5: Commit**
  ```bash
  git add src/main/paths.ts src/main/index.ts src/main/guard/setup.ts src/shared/types.ts src/preload/index.ts electron-builder.yml tests/unit/guard-setup.test.ts tests/unit/release-config.test.ts
  git commit -m "feat: wire the guard into the app, in test mode for automated runs"
  ```

---

### Task 6: The UI: badge, Réglages sections, end-to-end

**Files:**
- Create: `src/renderer/state/guard-context.tsx`, `src/renderer/components/GuardBadge.tsx`, `src/renderer/components/GuardSection.tsx`, `tests/unit/guard-section.test.tsx`, `tests/e2e/guard.spec.ts`
- Modify: `src/renderer/App.tsx`, `src/renderer/components/TopBar.tsx`, `src/renderer/components/SettingsDialog.tsx`, `src/renderer/styles/global.css`, `tests/packaged/packaged.spec.ts`

**Interfaces:**
- Consumes: `window.forty.guard` (Task 5), `GuardStatus`, `GuardOutcome`.
- Produces:
  ```ts
  // guard-context.tsx
  export interface GuardApi {
    status: GuardStatus | null;   // null while loading or when the guard is unavailable
    error: string | null;         // cleanError of a rejected status()
    busy: boolean;
    message: string | null;       // the last outcome's message
    enable(): Promise<void>; disable(): Promise<void>;
    examStart(seconds: number): Promise<void>; examStop(): Promise<void>;
    refresh(): Promise<void>;
  }
  export function GuardProvider(props: { children: ReactNode }): JSX.Element;
  export function useGuard(): GuardApi;
  // GuardBadge.tsx
  export function GuardBadge(props: { onOpenSettings(): void }): JSX.Element | null;
  // GuardSection.tsx
  export function GuardSection(): JSX.Element;
  ```
- `GuardProvider`: loads `status()` once; refreshes on window `focus`; while `status.examUntil` is set, refreshes every 5 s (so the screen sees the watchdog give internet back). Each action sets `busy`, stores the outcome's `message` and `status`. Mounted in `App.tsx` inside `SettingsProvider`, around `CourseProvider`.
- `GuardBadge` (in the top bar, before the gear): exam on → « 🌐 Internet coupé »; else `aiBlock` `on` → « 🛡 IA bloquée », `partial` → « 🛡 Blocage à mettre à jour », `off` → « Bloquer l'IA ». Each is a `button` that calls `onOpenSettings`. `status` null → nothing.
- `GuardSection` = two `section.settings-section` in the dialog, placed right after « Lecture »:
  1. `<h3>Sites d'IA</h3>`, the state sentence, then:
     - `off` → button « Bloquer les sites d'IA » + the password hint;
     - `partial`, or helper `outdated` → button « Mettre à jour le blocage » + the hint;
     - `on` → button « Enlever le blocage », disabled during an exam with « Pas pendant un examen. » next to it;
     - `<details><summary>Voir les sites bloqués</summary><ul>` service names `</ul></details>`;
     - the last `message` in a `role="status"` element (shared by both sections).
  2. `<h3>Internet pendant les examens</h3>`, the sentence, « Internet est coupé jusqu'à {HH:MM}. » when cut (`toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })`), button « Essayer : couper internet 1 minute » (calls `examStart(60)`, hidden while cut), and button « Rétablir internet » (always there, calls `examStop()`).
  All buttons are disabled while `busy`. If `status` is null and `error` is set, the section shows the error.

- [ ] **Step 1: Write the failing unit tests** in `tests/unit/guard-section.test.tsx` (jsdom; stub `window.forty.guard` with `vi.fn`s returning chosen statuses; render `<GuardProvider><GuardSection /><GuardBadge onOpenSettings={open} /></GuardProvider>`):
  - `invites to block when off`: status `missing`/`off` → text « Le blocage est éteint. Les sites d'IA sont ouverts. », button « Bloquer les sites d'IA », the password hint, badge « Bloquer l'IA »; clicking the badge calls `open`.
  - `blocks and says so`: `enable` resolves `{ ok: true, message: "C'est fait : …", status: <ready/on> }` → after the click, the status element shows the message, « Le blocage est actif ✓ », button « Enlever le blocage », badge « 🛡 IA bloquée ».
  - `asks to update a changed list`: status `outdated`/`partial` → « La liste des sites a changé. Mets le blocage à jour. », button « Mettre à jour le blocage », badge « 🛡 Blocage à mettre à jour ».
  - `locks the block during an exam`: status `ready`/`on`, `examUntil` = `2026-11-29T15:07:00` local → « Enlever le blocage » disabled, « Pas pendant un examen. » shown, « Internet est coupé jusqu'à 15:07. », no « Essayer » button, « Rétablir internet » enabled, badge « 🌐 Internet coupé ».
  - `tries the cut for one minute`: click « Essayer : couper internet 1 minute » → `examStart` called with `60`.
  - `lists the blocked services`: the details list shows each name from `status.services`.
  - `shows a cancel calmly`: `enable` resolves `{ ok: false, message: "Tu as annulé : rien n'a changé.", status }` → that text is in the status element.

- [ ] **Step 2: Run them to see them fail**
  Run: `npx vitest run tests/unit/guard-section.test.tsx`
  Expected: FAIL (modules not found).

- [ ] **Step 3: Implement** the context, badge, section, `TopBar`/`SettingsDialog`/`App` changes and the CSS (reuse `.btn`, `.settings-section`, `.settings-hint`, `.check-row` styles; the badge is a small pill like `.badge`, accent colour when on, muted when off).

- [ ] **Step 4: Run the unit tests**
  Run: `npx vitest run tests/unit/guard-section.test.tsx && npm run typecheck`
  Expected: PASS.

- [ ] **Step 5: Write the e2e test** `tests/e2e/guard.spec.ts` — every launch passes `FORTY_GUARD_TEST_ROOT: <mkdtemp>`:
  - `blocks the AI sites from the top bar`: click « Bloquer l'IA » → dialog « Réglages » → « Bloquer les sites d'IA » → status text starts with « C'est fait » → top bar shows « 🛡 IA bloquée »; `<root>/etc/hosts` contains `0.0.0.0 chatgpt.com` and still starts with `127.0.0.1\tlocalhost`. Restart the app on the same root and userData → the badge is still « 🛡 IA bloquée » (always on).
  - `cuts internet for a minute and gives it back`: block, then « Essayer : couper internet 1 minute » → badge « 🌐 Internet coupé », « Internet est coupé jusqu'à », « Enlever le blocage » disabled; « Rétablir internet » → « Internet est revenu ✓ », badge « 🛡 IA bloquée »; `<root>/calls.log` contains `pfctl -X 4242`.
  - `gives internet back when Forty is killed` (Review Focus 3): block, start the cut, then `app.process().kill('SIGKILL')`; poll (≤ 8 s) until `<root>/run/forty-guard/until` and `<root>/pf-anchor` are gone.
  - `a cancelled password changes nothing`: create `<root>/cancel` before clicking « Bloquer les sites d'IA » → « Tu as annulé : rien n'a changé. », the hosts file is unchanged, badge still « Bloquer l'IA ».
  - `removes the block with the password`: block, then « Enlever le blocage » → « Le blocage est enlevé. », badge « Bloquer l'IA », no `Forty: AI block` line left in the hosts file.

- [ ] **Step 6: Extend the packaged test** (`tests/packaged/packaged.spec.ts`): the app bundle has `Contents/Resources/guard/forty-guard.sh`, and the top bar shows « Bloquer l'IA » (hidden mode → test mode, so nothing real happens).

- [ ] **Step 7: Run everything** (outside Claude's sandbox)
  Run: `npx vitest run && npm run typecheck && npm run test:e2e`
  Expected: all PASS (the existing 25 e2e plus the 5 new ones; skips unchanged).

- [ ] **Step 8: Commit**
  ```bash
  git add src/renderer tests/unit/guard-section.test.tsx tests/e2e/guard.spec.ts tests/packaged/packaged.spec.ts
  git commit -m "feat: the AI block badge and the Réglages sections"
  ```

---

### Task 7: Try it on the real Mac (the user, with their password)

No automated test can prove that the real `pf` and `/etc/hosts` work: they need the Mac password. This task is a checklist **for the user**. The agent does not run these commands; it gives them, then records the answers.

> The list keeps the API addresses open, so Claude Code should keep working while the block is on. Step 2 checks it.

- [ ] **Step 1:** `npm run dev`, click « Bloquer l'IA », then « Bloquer les sites d'IA », type the password. Expected: « 🛡 IA bloquée ».
- [ ] **Step 2:** in Forty's terminal: `curl -sS -m 5 https://chatgpt.com -o /dev/null` → fails (`Couldn't connect` or similar); `curl -sS -m 5 https://example.com -o /dev/null` → works. In Safari and Chrome (after a restart), `chatgpt.com` and `claude.ai` do not open. Claude Code still answers.
- [ ] **Step 3:** « Essayer : couper internet 1 minute ». Expected: no password asked (the helper is installed); `curl -sS -m 5 https://example.com -o /dev/null` fails; after about 1 minute it works again, and the badge goes back to « 🛡 IA bloquée ».
- [ ] **Step 4:** start the cut again, then quit Forty with Cmd+Q. Expected: internet is back within a few seconds.
- [ ] **Step 5:** « Enlever le blocage » asks for the password and `chatgpt.com` opens again.
- [ ] **Step 6:** if a step fails, write down what was seen; the fix becomes a follow-up task on this branch.

---

## Self-review notes

- Spec §10 « sur tout le Mac, navigateurs et terminal »: `/etc/hosts` is read by the system resolver, so browsers and the terminal both obey it (Task 7 checks it for real). Known limit, accepted by the spec (« pas une prison »): a browser set to its own secure DNS for every name, or a VPN, can go around it.
- §10 « et leurs adresses d'API »: left out on purpose, by the user's choice (Global Constraints).
- §10 « liste … fichier de contenu, facile à compléter »: `content/blocklist.json` (Task 1). A changed list after an update asks for the password once (Task 4, « asks again when the list changed »).
- §10 « badge 🛡 IA bloquée »: Task 6. « désactiver … avec le mot de passe, jamais pendant un examen »: Task 4 + helper exit 3.
- §10 exam: `pf` anchor, deadline, crash, reboot (`/var/run` and `pf` rules do not survive a boot), next start, « Rétablir internet »: Tasks 2, 4, 6.
- §13 activation with the Mac password: the top-bar button (the full welcome flow is plan 8).
- §14.3 no update check during an exam: Task 5.


## Change of 2026-12-04 (after the first real-Mac test)

- **Install bug fixed.** The root shell started by `osascript` cannot read files in protected folders such as the Desktop (macOS privacy, TCC): `/bin/cat` of the bundled helper failed with « Operation not permitted ». `AdminJob.install` is now `{ helperBase64, helperSha256, hosts, user }`: the helper travels inside the admin script, is rebuilt with `base64 -D` in a root-only temp file and is still checked against its SHA-256. Root reads no user file.
- **Touch ID to remove the block** (asked by the user). The sudoers rule now also allows `<helper> unblock`. `GuardService.disable()` asks `verifyUser("enlever le blocage des sites d'IA")` (Electron `systemPreferences.promptTouchID`) when the helper is ready; if it says yes it runs `sudo -n … unblock`. Touch ID missing, cancelled or failed, or an older rule without `unblock` → the macOS password dialog, as before. Never during an exam. Never in test mode.
- **Tradeoff, accepted by the user:** with `unblock` in the sudoers rule, a terminal command `sudo -n /Library/PrivilegedHelperTools/forty-guard unblock` can remove the block without a password. Forty's own button still asks Touch ID or the password.
