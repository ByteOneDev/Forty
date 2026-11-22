# Forty — Plan 3 : le moteur de cours — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Forty becomes a course app. It reads courses from content folders and opens on a course map. A mission screen shows the idea, a clickable line-by-line example with a glossary, steps to tick, hints from « Je bloque » and a « Vérifier » button. A module screen hands the work in through Git (« Rendre ») and runs the piscine-style Moulinette (grade /100, raw trace plus plain-French trace, cooldown, history).

**Architecture:**
- **Content** lives in `content/` (JSON with a tiny inline markup) and ships inside the app as an `extraResources` folder. A loader in main validates it once at startup.
- **Pure logic** sits in `src/shared/`: types, markup parser, progress normalisation, lock rules and cooldown.
- **Main side** is in `src/main/course/`: loader, progress store, test runner (real `bash` in temp folders), Git rendu (module folder = working repo, bare repo in userData = « vogsphere »), Moulinette grading, and a `CourseService` that wires it all to IPC.
- **Renderer** gets a course context, a course map, a module screen and a real mission panel. The editor and terminal open in the mission folder.

**Tech Stack:** existing stack (Electron 45, React 19, TS 7, Vitest 5, Playwright 1.65) + system `bash` (`/bin/bash`) and `git` (Xcode Command Line Tools). No new npm dependency.

**Spec:** `docs/superpowers/specs/2026-11-22-forty-ide-design.md` — §4, §5, §6 (and §15 step 3).

**Branch:** `plan-3-moteur-de-cours`, cut from `plan-2-app-installable` (neither earlier plan is merged into `main`; this plan needs their code).

## Global Constraints

- **Commits** are signed with the repo-local identity `Forty` (already configured). Never push, merge or publish without the user's explicit OK.
- **Hierarchy** (spec §4): Cours › Module › Mission. Shell is mandatory. C, Git and Python have `requires: ["shell"]` and open when every Shell module is validated.
- **Unlock rules:**
  - Missions unlock one after another, and earlier ones stay readable.
  - A module is **validated at ≥ 50/100**, which unlocks the next module.
  - Validation is **sticky**: a later, worse run never re-locks anything.
- **Mission folder:** `~/Forty/<course>/<module>/<mission>/` (spec §4). The module folder `~/Forty/<course>/<module>/` is a Git working repo whose `origin` is the bare repo `<userData>/vogsphere/<course>/<module>.git`.
- **Mission screen order** (spec §5): idea → example (click a line, see its explanation) → « À toi ! » steps (3–5) with the file to hand in → « Je bloque » (exactly 3 hints, one by one) → « Vérifier ».
- **Moulinette rules** (spec §6.2):
  - It grades only what was pushed.
  - **All or nothing** per exercise.
  - It **stops at the first failed exercise**; later exercises are « pas corrigé ».
  - An exercise folder must hold **exactly** the declared files: missing or extra → 0.
  - Grade = sum of the points of passed exercises (points per module sum to 100).
  - Validated at ≥ 50.
  - **Cooldown default 15 min**, configurable 0–60 (`Settings.moulinetteCooldownMin`).
  - History of every run.
  - Raw trace **and** the same trace in plain French side by side.
- **Test runs** (spec §6.3):
  - Scripts run with `/bin/bash <script>` in a fresh temp folder.
  - `PATH=/usr/bin:/bin:/usr/sbin:/sbin`, `HOME=<tmp>`, `LANG=C`, `LC_ALL=C`.
  - Each run has a limit of **5000 ms** by default; on timeout the whole process group is killed.
  - stdout and stderr are each capped at **64 KiB**.
- **Every error is a plain French sentence**; the raw detail goes in a collapsible « Détail ».
- **Exact copy** (use verbatim):
  - case mismatch: « Ton fichier s'appelle `{actual}`, mais il doit s'appeler `{expected}` : les majuscules comptent. »
  - missing: « Je ne trouve pas `{name}` dans le dossier de la mission. »
  - timeout: « Ton script tourne depuis plus de {s} secondes : il y a peut-être une boucle sans fin. »
  - no Git: « Git n'est pas encore installé sur ton Mac. Dans le terminal, tape : xcode-select --install »
  - cooldown: « Tu pourras relancer la Moulinette dans {n} min. »
  - validated: « Module validé 🎉 »
  - below 50: « Il faut 50 pour valider. Tu peux corriger et relancer. »
- **Content format** (spec §16 leaves it to the builder): JSON files. Text fields use the inline markup below; it is never rendered as HTML.
  - `` `code` ``
  - `**gras**`
  - `[[terme]]` or `[[libellé|terme]]` → a glossary word. Every term must exist in the course `glossary.json`; this is the anti-goal « mot technique sans explication » made testable.
- **Test hooks by env only:**
  - `FORTY_CONTENT` = content root.
  - Existing hooks stay: `FORTY_HOME`, `FORTY_USER_DATA`, `FORTY_HIDDEN`.
- **Rulings taken in this plan** (spec §16 leaves file layout and formats to the builder):
  - Spec §6.2 names the rendu repo `~/Forty/rendu/<module>`. Instead, the **module folder itself is the Git repo**, so the student works and hands in from the same place, like a cloned vogsphere repo at the piscine. Cost if wrong: moving repos later is a small migration.
  - Spec §4 says « Markdown + JSON ». Content is **JSON whose text fields use a tiny Markdown subset** (above). It is simpler to validate, and no HTML is ever rendered.
  - Git stores only 644/755 permissions and no dates. `mode`/`mtime` checks therefore make sense in « Vérifier » only. Exercises that grade permissions or dates through the Moulinette must be handed in as a `.tar`, like the piscine; plan 4 adds that check when it writes those missions.
- **Out of scope** (later plans):
  - The real Shell course text (plan 4). This plan ships only a 2-mission starter `shell00`.
  - Norme and forbidden functions, plus the C/Python/Git runners (plan 9).
  - « Écouter » and Focus mode (plan 8).
  - Révisions and Examens tabs (plans 6–7).

## Review Focus

1. **A student script that never ends, starts a background child, or prints without stopping.** Expected: it is killed at the time limit together with its children, output is capped, and the app stays responsive. Tested in Task 4.
2. **macOS disks ignore letter case** (`fs.access('z')` succeeds for a file named `Z`). Expected: name checks, script lookup and the Moulinette's extra-file check all compare exact names from `readdir`, so `Z` ≠ `z`. Tested in Tasks 4 and 6.
3. **The user's global Git config is hostile.** Examples: `commit.gpgsign=true`, a `core.hooksPath` with a failing hook, `init.defaultBranch=master`, no `user.name`. Expected: « Rendre » still commits and pushes `main`. Tested in Task 5.
4. **What gets graded is the pushed state, not local edits.** Edge cases: nothing pushed yet, local edits after the push, a `.DS_Store` dropped by Finder. Expected: the Moulinette grades only the pushed commit, says « Tu n'as encore rien rendu. » when nothing is pushed, and never sees `.DS_Store`. Tested in Tasks 5 and 6.
5. **`progress.json` is missing, corrupt or old, and several clicks arrive at once.** Expected: defaults with no crash. Two quick writes (Vérifier + hint) both land, because writes are serialised. Refs from the renderer that are unknown or contain `..` are refused. Tested in Tasks 3 and 7.

---

## File Structure

```
content/courses.json                      course order: ["shell","c","git","python"]
content/<course>/course.json              { id, title, summary, requires, modules }
content/<course>/glossary.json            { "terme": "définition simple" }
content/<course>/<module>/module.json     { id, title, missions: [{ id, points }] }
content/<course>/<module>/<mission>/mission.json
src/shared/course.ts                      content + check + progress types, refs, keys
src/shared/markup.ts                      parseInline, glossaryTerms
src/shared/progress.ts                    normalizeProgress, course/module/mission states, cooldownLeftMs, bestGrade
src/main/course/content.ts                loadCatalog, toPublic, ContentError
src/main/course/progress-store.ts         loadProgress, saveProgress
src/main/course/fs-exact.ts               exactEntry (case-exact lookup)
src/main/course/runner.ts                 runChecks
src/main/course/git.ts                    runGit, gitInstalled
src/main/course/rendu.ts                  ensureModuleRepo, submit, pushedCommit, exportPushed
src/main/course/moulinette.ts             gradeModule
src/main/course/service.ts                CourseService
src/renderer/state/course-context.tsx     catalog + progress + refresh
src/renderer/components/Markup.tsx        inline markup + glossary tooltips
src/renderer/components/CourseMap.tsx
src/renderer/components/ModuleView.tsx
src/renderer/components/MissionPanel.tsx  (rewritten)
tests/fixtures/content/                   small demo content used by unit + e2e tests
```

---

### Task 1: Shared course types and inline markup

**Files:**
- Create: `src/shared/course.ts`, `src/shared/markup.ts`
- Test: `tests/unit/markup.test.ts`

**Interfaces:**
- Produces in `course.ts`:

```ts
export interface ModuleRef { course: string; module: string }
export interface MissionRef extends ModuleRef { mission: string }
export const moduleKey = (r: ModuleRef) => `${r.course}/${r.module}`;
export const missionKey = (r: MissionRef) => `${r.course}/${r.module}/${r.mission}`;

export type CodeLanguage = 'shell' | 'c' | 'python' | 'plaintext';
export interface ExampleLine { code: string; explain: string }          // explain: markup
export interface MissionInfo {
  id: string; title: string; points: number;
  idea: string;                                                       // markup
  example: { language: CodeLanguage; lines: ExampleLine[] };
  steps: string[];                                                    // 3–5, markup
  hints: [string, string, string];                                    // markup
  rendu: string[];        // exact entry names expected in the mission folder
  editorFile: string | null;   // one of rendu, or null → editor shows brouillon.sh
}
export interface ModuleInfo { id: string; title: string; missions: MissionInfo[] }
export interface CourseInfo { id: string; title: string; summary: string; requires: string[]; glossary: Record<string, string>; modules: ModuleInfo[] }
export interface Catalog { courses: CourseInfo[] }

export interface FileExpect {
  path: string; exists?: boolean;                // default true
  type?: 'file' | 'dir' | 'symlink'; content?: string;
  mode?: string;          // octal permission bits, e.g. "755"
  size?: number; mtime?: string;   // "YYYY-MM-DDTHH:MM", local time, minute precision
  linkTarget?: string;
}
export type MissionTest =
  | { kind: 'file'; name: string; expect: FileExpect; hint?: string }
  | { kind: 'script'; name: string; script: string; args?: string[]; stdin?: string;
      env?: Record<string, string>; setup?: Record<string, string>;
      stdout?: string; exitCode?: number; files?: FileExpect[]; timeoutMs?: number; hint?: string };
export interface MissionFull extends MissionInfo { tests: MissionTest[] }
export interface ModuleFull extends Omit<ModuleInfo, 'missions'> { missions: MissionFull[] }
export interface CourseFull extends Omit<CourseInfo, 'modules'> { modules: ModuleFull[] }
export interface CatalogFull { courses: CourseFull[] }

export interface CheckItem { name: string; ok: boolean; message?: string; hint?: string; detail?: string }
export interface CheckReport { ok: boolean; items: CheckItem[] }

export interface TraceEntry { mission: string; status: 'ok' | 'ko' | 'skipped'; points: number; simple: string }
export interface MoulinetteRun { at: string /* ISO */; grade: number; commit: string; entries: TraceEntry[]; raw: string }
export interface MissionProgress { done: boolean; hintsShown: number; steps: number[] }
export interface ModuleProgress { runs: MoulinetteRun[]; validated: boolean }
export interface Progress { version: 1; missions: Record<string, MissionProgress>; modules: Record<string, ModuleProgress> }

export interface SubmitStep { command: string; explain: string; ok: boolean; output: string }
export interface SubmitResult { ok: boolean; message: string; steps: SubmitStep[] }
export type MoulinetteOutcome =
  | { status: 'cooldown'; waitMin: number } | { status: 'nothing' } | { status: 'no-git' }
  | { status: 'done'; run: MoulinetteRun; validated: boolean };
```
- Produces in `markup.ts`:
  - `type InlineNode = { t: 'text'; v: string } | { t: 'code'; v: string } | { t: 'bold'; v: string } | { t: 'term'; label: string; key: string }`
  - `parseInline(text: string): InlineNode[]` — no nesting. An unclosed marker stays literal text. Adjacent text is merged. `key` is lower-cased.
  - `glossaryTerms(text: string): string[]` — the keys.

- [ ] **Step 1: Write failing tests** `tests/unit/markup.test.ts`:
  - ``parseInline('Tape `ls` puis **Entrée**')`` → `[text 'Tape ', code 'ls', text ' puis ', bold 'Entrée']`
  - `parseInline('Un [[dossier]] et des [[fichiers|Fichier]]')` → terms `{label:'dossier',key:'dossier'}`, `{label:'fichiers',key:'fichier'}`
  - ``parseInline('a ` b')`` → `[text 'a ` b']` (unclosed); `parseInline('[[x')` → `[text '[[x']`; `parseInline('')` → `[]`
  - `parseInline('<b>hi</b>')` → one text node with that exact string
  - `glossaryTerms('[[A]] et [[b|C]]')` → `['a','c']`
- [ ] **Step 2:** `npx vitest run tests/unit/markup.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Write `course.ts` (types only) and `markup.ts` (single left-to-right scan).
- [ ] **Step 4:** run → PASS; `npm run typecheck` → no errors.
- [ ] **Step 5: Commit** `feat: course types and inline markup parser`.

---

### Task 2: Content loader and fixture content

**Files:**
- Create: `src/main/course/content.ts`, `tests/fixtures/content/**`
- Test: `tests/unit/content.test.ts`

**Interfaces:**
- Consumes: Task 1 types, `glossaryTerms`.
- Produces:
  - `class ContentError extends Error` — the message names the file and the reason.
  - `loadCatalog(root: string): Promise<CatalogFull>`
  - `toPublic(c: CatalogFull): Catalog` — drops `tests`.
  - `findMission(c: CatalogFull, r: MissionRef): MissionFull | null`
  - `findModule(c: CatalogFull, r: ModuleRef): ModuleFull | null`
- **Layout read:**
  - `courses.json` holds an array of course ids, in display order.
  - Each course has `course.json` with `modules: string[]` (order) and `glossary.json`.
  - Each module has `module.json` with `missions: [{ id, points }]` (order and points).
  - Each mission has `mission.json` with every `MissionInfo` field except `id` and `points`, plus `tests`.
  - Each `id` comes from its folder name, and must equal the `id` field in course and module files.
- **Validation** (throw `ContentError` on the first problem):
  - ids match `^[a-z0-9][a-z0-9-]*$`
  - `requires` names existing courses
  - points are integers ≥ 1 summing to 100 in every module that has missions
  - `hints.length === 3`; `steps.length` in 3–5
  - `rendu` is non-empty; each name has no `/`, is not `..`, does not start with `.`
  - `editorFile` is null or in `rendu`
  - `tests` is non-empty; a script test's `script` is in `rendu`
  - each `file` test's `expect.path` first segment is in `rendu`
  - every glossary term used anywhere in the mission's markup fields (idea, explains, steps, hints, test hints) exists in that course's glossary
- **Fixture** `tests/fixtures/content/`:
  - `courses.json` = `["demo","suite"]`.
  - `demo`: title « Démo », glossary `{ "fichier": "Une boîte qui garde du texte." }`, modules `demo00` and `demo01`.
  - `demo00/ex00` (50 pts): rendu `["z"]`, file test `z` content `"Z\n"`.
  - `demo00/ex01` (50 pts): rendu `["hello.sh"]`, script test `hello.sh` stdout `"Bonjour\n"`.
  - `demo01/ex00` (100 pts): rendu `["a"]`, file test `a` exists.
  - `suite`: title « Suite », `requires: ["demo"]`, module `suite00/ex00` (100 pts).
  - All texts are short French. ex00's idea uses `[[fichier]]`.

- [ ] **Step 1: Write the fixture and failing tests.** A helper copies the fixture into a tmp dir and lets a test edit one JSON file.
  - fixture loads: 2 courses in order, `demo` has 2 modules, `demo00` has 2 missions with points 50/50, `suite.requires` is `['demo']`
  - `toPublic` result has no `tests` key anywhere (`JSON.stringify` does not contain `"tests"`)
  - each of these throws `ContentError` naming the file: points summing to 90; 2 hints; 6 steps; rendu `['../x']`; rendu `['.hidden']`; `editorFile: 'nope'`; a script test whose script is not in rendu; `[[inconnu]]` in a step; `requires: ['ghost']`; a mission folder `Ex00` (bad id)
  - `findMission(c, {course:'demo',module:'demo00',mission:'ex01'})?.rendu` → `['hello.sh']`; unknown or `'..'` → `null`
- [ ] **Step 2:** `npx vitest run tests/unit/content.test.ts` → FAIL.
- [ ] **Step 3:** Implement `content.ts` (`readFile` + `JSON.parse`; wrap parse errors in `ContentError`).
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5: Commit** `feat: load and validate course content`.

---

### Task 3: Progress, lock rules and cooldown

**Files:**
- Create: `src/shared/progress.ts`, `src/main/course/progress-store.ts`
- Test: `tests/unit/progress.test.ts`, `tests/unit/progress-store.test.ts`

**Interfaces:**
- Consumes: Task 1 types (rules take `Catalog`; `CatalogFull` is structurally compatible).
- Produces:
  - `EMPTY_PROGRESS: Progress`
  - `normalizeProgress(raw: unknown): Progress` — drops malformed entries. `hintsShown` is clamped to 0–3. `steps` keeps integers 0–4.
  - `type State = 'soon' | 'locked' | 'open' | 'done'`
  - `courseState(c: Catalog, p: Progress, courseId: string): State`
    - `soon` when the course has no modules.
    - `done` when every module is validated.
    - `locked` when a required course is not `done`.
  - `moduleState(c, p, r: ModuleRef): Exclude<State, 'soon'>`
    - `done` = validated.
    - `locked` if the course is locked, or the previous module is not validated.
  - `missionState(c, p, r: MissionRef): Exclude<State, 'soon'>`
    - `done` = `missions[key].done`.
    - `locked` if the module is locked.
    - Otherwise `locked` only if the previous mission is not done **and** the module is not validated.
  - `cooldownLeftMs(p: Progress, r: ModuleRef, cooldownMin: number, now: number): number` — counted from the last run's `at`; never below 0.
  - `bestGrade(p: Progress, r: ModuleRef): number | null`
  - `loadProgress(file: string): Promise<Progress>` (missing/broken → `EMPTY_PROGRESS`) and `saveProgress(file: string, p: Progress): Promise<void>` (write `<file>.<pid>.<random>.tmp` then rename).

- [ ] **Step 1: Write failing tests** using a hand-built `Catalog` shaped like the fixture:
  - fresh progress: `demo` open, `suite` locked; `demo00` open, `demo01` locked; `ex00` open, `ex01` locked
  - after `missions['demo/demo00/ex00'].done = true` → `ex01` open
  - after `modules['demo/demo00'].validated = true` → `demo01` open and `ex01` open even though ex00 is not done
  - all demo modules validated → `courseState(demo) === 'done'`, `suite` open
  - a course with `modules: []` → `'soon'`
  - `cooldownLeftMs` with a run at `T`, 15 min, now `T+5min` → `600000`; now `T+20min` → `0`; no run → `0`; cooldown 0 → `0`
  - `bestGrade` over runs 20, 70, 40 → `70`; none → `null`
  - `normalizeProgress('garbage')` → `EMPTY_PROGRESS`; `{missions:{k:{done:'yes',hintsShown:9,steps:[1,'x',7]}}}` → `{done:false,hintsShown:3,steps:[1]}`
  - store: missing file → empty; file `'{oops'` → empty; save then load round-trips; no `.tmp` file left in the folder
- [ ] **Step 2:** run both files → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5: Commit** `feat: course progress, unlock rules and Moulinette cooldown`.

---

### Task 4: The check runner (« Vérifier »)

**Files:**
- Create: `src/main/course/fs-exact.ts`, `src/main/course/runner.ts`
- Test: `tests/unit/runner.test.ts` (real `/bin/bash`, tmp folders)

**Interfaces:**
- Consumes: `MissionTest`, `FileExpect`, `CheckReport`.
- Produces:
  - `exactEntry(dir: string, name: string): Promise<{ found: 'exact' } | { found: 'case'; actual: string } | { found: 'none' }>` — uses `readdir`, never `access`.
  - `runChecks(tests: MissionTest[], dir: string, opts?: { bash?: string }): Promise<CheckReport>` — `ok` = every item ok. One item per test, `name` = the test's `name`. A failed item carries the test's `hint`.
- **File checks** (`FileExpect` against `dir`):
  - The path is looked up segment by segment with `exactEntry`.
  - `lstat` is used for type, mode (`& 0o777`), size and mtime (local `YYYY-MM-DDTHH:MM`). `readlink` is used for `linkTarget`.
  - The first mismatch decides the message.
- **Script checks:**
  1. `exactEntry` on the script; a missing script gives the missing/case message.
  2. Copy the script into a fresh `mkdtemp` and write the `setup` files (mkdir -p).
  3. `spawn(bash, [script, ...args], { cwd: tmp, detached: true, env })` with the env from Global Constraints plus `test.env`; write `stdin` then close it.
  4. On timeout, `process.kill(-pid, 'SIGKILL')`.
  5. Compare stdout (exact) → exit code (when set) → `files` (relative to tmp).
  6. Always `rm -rf` tmp.
- **Messages** (French):
  - missing, case and timeout: exact copy from Global Constraints.
  - should not exist: « `{p}` ne devrait pas exister. »
  - wrong type: « `{p}` doit être un {fichier|dossier|lien}, pas un {…}. »
  - content or stdout differs only by one final `\n`: « Il manque un retour à la ligne à la fin de `{p}`. » / « Il y a un retour à la ligne en trop à la fin de `{p}`. » (for stdout, `{p}` is « ce que ton script affiche »).
  - other content: « Le contenu de `{p}` n'est pas le bon. »
  - other stdout: « Ton script n'affiche pas ce qu'il faut. »
  - mode: « Les droits de `{p}` sont `{-rw-r--r--}`, il faut `{-rwxr-xr-x}`. » (ls-style string, with the `-`/`d`/`l` prefix)
  - size: « `{p}` fait {n} octets, il en faut {m}. »
  - mtime: « La date de `{p}` est le {dd/mm/yyyy à HH:MM}, il faut le {…}. »
  - link: « Le lien `{p}` pointe vers `{a}`, il doit pointer vers `{b}`. »
  - exit code: « Ton script se termine avec le code {n} au lieu de {m}. »
- **`detail`** holds the raw values, `Attendu : <JSON.stringify(expected)>\nReçu : <JSON.stringify(actual)>`, plus `stderr` when it is non-empty.

- [ ] **Step 1: Write failing tests** (each in its own tmp dir):
  - file `z` = `"Z\n"` → ok; file named `Z` instead → message is the case sentence with `Z` and `z`
  - `"Z"` vs expected `"Z\n"` → « Il manque un retour à la ligne à la fin de `z`. »
  - chmod 644 vs `mode:'755'` → message contains `-rw-r--r--` and `-rwxr-xr-x`
  - a dir where a file is expected → « `z` doit être un fichier, pas un dossier. »
  - `exists:false` on an existing file → « ne devrait pas exister »
  - `utimes` to 2026-06-01 23:42 local with `mtime:'2026-06-01T23:42'` → ok; with `'2026-06-02T10:00'` → message contains `01/06/2026 à 23:42`
  - symlink `l -> a` with `linkTarget:'b'` → link message
  - script `echo Bonjour` with stdout `"Bonjour\n"` → ok; script `echo Salut` → stdout message, `detail` contains `"Salut\\n"`
  - script `exit 3` with `exitCode:0` → « code 3 au lieu de 0 »
  - script `cat` with `stdin:'abc'` and stdout `'abc'` → ok; `setup:{'in.txt':'x'}` plus script `cat in.txt` → ok
  - script `echo $HOME > where; pwd >> where` → the tmp copy is used: the student folder gets no `where` file
  - **Review Focus 1** (`{s}` in the timeout copy = `Math.max(1, Math.round(timeoutMs / 1000))`):
    - `while true; do :; done` with `timeoutMs: 500` → finishes in < 2 s; message contains « boucle sans fin » and « 1 secondes »
    - `sleep 30 & wait` with `timeoutMs: 500` → finishes in < 2 s, and no `sleep 30` child survives (`pgrep -f "sleep 30"` exits 1)
    - `yes` with `timeoutMs: 500` → finishes, and `detail` is ≤ 64 KiB + 200 chars
  - **Review Focus 2:** script lookup for `hello.sh` when the file is `Hello.sh` → case message (not run)
- [ ] **Step 2:** `npx vitest run tests/unit/runner.test.ts` → FAIL.
- [ ] **Step 3:** Implement `fs-exact.ts` then `runner.ts`.
- [ ] **Step 4:** run → PASS (and again, to make sure the timing tests are stable).
- [ ] **Step 5: Commit** `feat: run mission checks with bash in a temp folder`.

---

### Task 5: Git rendu (« Rendre »)

**Files:**
- Create: `src/main/course/git.ts`, `src/main/course/rendu.ts`
- Test: `tests/unit/rendu.test.ts` (real `git`, tmp folders)

**Interfaces:**
- Consumes: `SubmitResult`, `SubmitStep`.
- Produces:
  - `runGit(cwd: string, args: string[], timeoutMs = 20000): Promise<{ code: number; stdout: string; stderr: string }>`
    - Uses `execFile('git', …)`. Never rejects on a non-zero exit.
    - env adds `GIT_TERMINAL_PROMPT=0`, `LC_ALL=C`.
    - Always prepends `-c commit.gpgsign=false -c core.hooksPath=/dev/null -c init.defaultBranch=main`.
  - `gitInstalled(): Promise<boolean>`
    - true if `xcode-select -p` exits 0, or `command -v git` (via `/bin/sh -c`) resolves to something other than `/usr/bin/git`.
    - It never runs `/usr/bin/git` when the Command Line Tools are missing, because that shim opens a macOS install dialog.
  - `ensureModuleRepo(moduleDir: string, bareDir: string): Promise<void>` — idempotent:
    - `mkdir -p` both folders.
    - `git init --bare` the bare repo if it has no `HEAD`.
    - If `moduleDir/.git` is missing: `git init`, `git checkout -B main`, local `user.name "Moi"` and `user.email "moi@forty.local"`, `remote add origin <bareDir>`, and write `.gitignore` = `".DS_Store\n"`.
  - `submit(moduleDir: string): Promise<SubmitResult>` — runs in order and stops at the first failure:
    - `git add -A` — « On met tous tes fichiers dans l'enveloppe du rendu. »
    - `git commit -m "rendu"` — « On ferme l'enveloppe : c'est une photo de ton travail, avec la date. »
    - `git push origin main` — « On envoie l'enveloppe à la Moulinette. »
    - `command` is that display text and `output` is stdout+stderr.
    - « nothing to commit » counts as ok, with output « Rien de nouveau depuis ton dernier rendu. »
    - `message` is « C'est rendu ✓ » or « Le rendu n'a pas marché. Regarde l'étape en rouge. »
  - `pushedCommit(bareDir: string): Promise<string | null>` — `rev-parse --verify refs/heads/main`.
  - `exportPushed(bareDir: string, destDir: string): Promise<string | null>` — `git --git-dir <bare> archive main | tar -x -C dest` (via `spawn` pipes). Returns the commit, or `null` when nothing was pushed.

- [ ] **Step 1: Write failing tests.** Each test sets `process.env.GIT_CONFIG_GLOBAL` to a tmp file and restores it after.
  - `gitInstalled()` → `true` on this Mac
  - `ensureModuleRepo` twice → no error; `.gitignore` contains `.DS_Store`; `git -C moduleDir branch --show-current` → `main`
  - write `ex00/z`, `submit` → `ok`, 3 steps all ok, `pushedCommit` is a 40-hex sha
  - second `submit` with no change → `ok`, commit step output « Rien de nouveau depuis ton dernier rendu. »
  - `exportPushed` into an empty dir → `ex00/z` exists with the content, and `.DS_Store` written in the module folder before submit is not exported
  - local edit after submit, not submitted → exported `z` still has the old content
  - fresh bare repo → `pushedCommit` and `exportPushed` return `null`
  - **Review Focus 3:** a global config with `commit.gpgsign=true`, `core.hooksPath=<dir with a pre-commit that exits 1>`, `init.defaultBranch=master` and no user → `submit` is ok and the bare repo has `main`
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS.
- [ ] **Step 5: Commit** `feat: hand in a module through a local Git repo`.

---

### Task 6: Moulinette grading

**Files:**
- Create: `src/main/course/moulinette.ts`
- Test: `tests/unit/moulinette.test.ts`

**Interfaces:**
- Consumes: `ModuleFull`, `exactEntry`, `runChecks` (injected for tests), `TraceEntry`.
- Produces: `gradeModule(mod: ModuleFull, title: string, pushedDir: string, now: Date, run = runChecks): Promise<{ grade: number; entries: TraceEntry[]; raw: string }>`.
- **For each mission, in order:**
  - **After a failure:** `skipped`, 0 pts, simple « Pas corrigé : un exercice avant celui-ci est raté. »
  - **No folder** (exact name): `ko`, « Tu n'as pas rendu le dossier `{id}`. »
  - **Folder entries ≠ `rendu`** (exact `readdir`, sorted):
    - missing: « Il manque `{name}` dans `{id}`. »
    - extra: « Il y a un fichier en trop dans `{id}` : `{name}`. La Moulinette refuse les fichiers en trop. »
  - **Otherwise** `run(tests, <pushedDir>/<id>)`:
    - all ok → `ok`, full points, « Bravo, tout est juste. »
    - else `ko`, 0 pts, and the first failed item's `message`.
- **Raw trace lines** (each section header is padded with `=` to 60 chars):
  - first line: `= Moulinette Forty — {title} — {now ISO} =`
  - per mission, a header line `= {id} `.
  - then `$> ls {id}`, the listing (one name per line), and for each check item `$> {item.name}` followed by `OK :D` or `KO :(` and its `message` and `detail` lines.
  - a skipped mission shows only `(pas corrigé)` under its header.
  - last line: `= Note finale : {grade}/100 =`

- [ ] **Step 1: Write failing tests** with the fixture `demo00` (ex00 50 pts, ex01 50 pts) and hand-made pushed dirs:
  - both right → grade 100, entries `ok, ok`, raw contains `= Note finale : 100/100 =` and `OK :D`
  - ex00 right, ex01 wrong output → 50, `ok, ko`
  - ex00 wrong, ex01 right → 0, `ko, skipped`; ex01's simple is the « Pas corrigé » sentence
  - ex00 folder missing → « Tu n'as pas rendu le dossier `ex00`. »
  - ex00 with an extra `notes.txt` → ko with the extra-file sentence naming `notes.txt`
  - **Review Focus 2:** `ex00/Z` instead of `z` → ko (missing `z` / extra `Z`), even on a case-insensitive disk
  - every header line in `raw` is exactly 60 chars long
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS.
- [ ] **Step 5: Commit** `feat: Moulinette grading with all-or-nothing, stop at first failure and trace`.

---

### Task 7: CourseService, IPC, preload, terminal folder and cooldown setting

**Files:**
- Create: `src/main/course/service.ts`
- Modify:
  - `src/shared/types.ts` — `Settings.moulinetteCooldownMin`, `FortyApi.course`, `pty.spawn(cwd?)`, IPC names
  - `src/shared/settings.ts` — default 15, clamp 0–60, rounded
  - `src/main/paths.ts` — `contentRoot()`
  - `src/main/pty-manager.ts` — `spawn(onData, onExit, cwd?)`
  - `src/main/index.ts` — load the catalog, wire IPC, and resolve the pty cwd inside the workspace (fallback: root)
  - `src/preload/index.ts`
  - `src/renderer/components/SettingsDialog.tsx` — section « Moulinette »: slider « Attente entre deux Moulinettes », 0–60, step 5, `{v} min`
- Test: `tests/unit/course-service.test.ts`, `tests/unit/settings.test.ts`, `tests/unit/pty-manager.test.ts`

**Interfaces:**
- Consumes: Tasks 2–6.
- Produces:
  - `contentRoot()`: `FORTY_CONTENT`, else `join(process.resourcesPath, 'content')` when `app.isPackaged`, else `join(app.getAppPath(), 'content')`.
  - IPC names: `course:catalog`, `course:progress`, `course:open`, `course:steps`, `course:hint`, `course:verify`, `course:submit`, `course:moulinette`.
  - `FortyApi.course`:

```ts
course: {
  catalog(): Promise<Catalog>;          // rejects with the ContentError message if content is broken
  progress(): Promise<Progress>;
  open(r: MissionRef): Promise<{ dir: string }>;   // dir relative to ~/Forty, e.g. "shell/shell00/ex00"
  setSteps(r: MissionRef, steps: number[]): Promise<void>;
  revealHint(r: MissionRef): Promise<number>;      // new hintsShown, max 3
  verify(r: MissionRef): Promise<CheckReport>;
  submit(r: ModuleRef): Promise<SubmitResult>;
  moulinette(r: ModuleRef): Promise<MoulinetteOutcome>;
};
pty: { spawn(cwd?: string): Promise<string>; /* rest unchanged */ }
```
- `new CourseService(deps)`, where `deps` is:
  - `catalog: CatalogFull`, `root: string` (`~/Forty`), `vogsphere: string` (`<userData>/vogsphere`), `progressFile: string`
  - `now: () => number`, `cooldownMin: () => Promise<number>`
  - `git?: { installed(): Promise<boolean> }` (default `gitInstalled`)
- The service has the same method names as `FortyApi.course`, plus `catalogPublic()`.
- **Rules:**
  - Every ref is checked against the catalog → otherwise throw « Mission inconnue. » / « Module inconnu. ». Ids never touch the disk before this check.
  - `open`, `verify`, `submit` and `moulinette` on a locked item throw « C'est encore fermé. »
  - `open` creates the mission folder and, if Git is installed, `ensureModuleRepo(<root>/<course>/<module>, <vogsphere>/<course>/<module>.git)`.
  - `verify` runs `runChecks` on the mission folder; a full pass sets `done: true`.
  - `submit` without Git → `{ ok:false, steps:[], message:<no-Git copy> }`; otherwise `ensureModuleRepo` then `submit`.
  - `moulinette` checks, in order:
    1. no Git → `no-git`
    2. cooldown > 0 → `cooldown` with `waitMin = ceil(ms/60000)`
    3. nothing pushed → `nothing`
    4. otherwise export into `mkdtemp`, `gradeModule`, remove the tmp folder, append the run (`at = new Date(now()).toISOString()`), set `validated ||= grade >= 50`, save, and return `done`.
  - All progress mutations go through one promise chain (`this.queue = this.queue.then(...)`): load → change → save.

- [ ] **Step 1: Write failing tests:**
  - `course-service.test.ts` uses the fixture catalog, tmp root/userData, a fake `now` and `cooldownMin: async () => 15`:
    - `open(demo/demo00/ex00)` → `{dir:'demo/demo00/ex00'}` and the folder exists
    - `open(demo/demo00/ex01)` → rejects « C'est encore fermé. »
    - `open({course:'demo',module:'..',mission:'ex00'})` → rejects « Mission inconnue. »
    - write `z`, `verify` → ok and progress `done`; `ex01` now opens
    - `revealHint` ×4 → 1, 2, 3, 3
    - `Promise.all([setSteps(ex00,[0,1]), revealHint(ex00)])` → both persisted (**Review Focus 5**)
    - `moulinette` before any submit → `nothing`
    - `submit` then `moulinette` → `done`, grade 50, validated true
    - a second `moulinette` at now + 5 min → `{status:'cooldown', waitMin:10}`; at + 16 min → `done`
    - with `git.installed` → false: `submit().message` is the no-Git copy; `moulinette` → `no-git`
  - `settings.test.ts`: default `moulinetteCooldownMin` 15; `-3` → 0; `99` → 60; `'x'` → 15
  - `pty-manager.test.ts`: `spawn(onData, onExit, '/tmp/x')` passes `cwd: '/tmp/x'`; without it, the manager's default cwd
- [ ] **Step 2:** run the three files → FAIL.
- [ ] **Step 3:** Implement the service, settings, pty cwd, `contentRoot`, IPC and preload. In `index.ts`, if `loadCatalog` throws, `course:catalog` rejects with its message. The rest of the app still works (Brouillon, Réglages).
- [ ] **Step 4:** `npx vitest run` → all PASS; `npm run typecheck` → clean.
- [ ] **Step 5: Commit** `feat: course service and IPC; terminal opens in a folder; Moulinette cooldown setting`.

---

### Task 8: Course map, module screen and navigation

**Files:**
- Create: `src/renderer/state/course-context.tsx`, `src/renderer/components/Markup.tsx`, `src/renderer/components/CourseMap.tsx`, `src/renderer/components/ModuleView.tsx`
- Modify:
  - `src/renderer/components/Layout.tsx` — views below
  - `src/renderer/components/TopBar.tsx` — `crumbs: { label: string; onClick?(): void }[]` replaces `crumb`
  - `src/renderer/styles/global.css`
- Test: `tests/unit/course-map.test.tsx`, `tests/unit/module-view.test.tsx` (jsdom, same setup as `tests/unit/settings-context.test.tsx`, with a fake `window.forty`)

**Interfaces:**
- Consumes: `FortyApi.course`, Task 3 rules, `parseInline`.
- Produces:
  - `CourseProvider` + `useCourse(): { catalog: Catalog | null; error: string | null; progress: Progress; refresh(): Promise<void> }`
  - `<Markup text={string} glossary={Record<string,string>} />`
    - Renders `InlineNode`s as React text, `<code>` and `<strong>` only.
    - A term is a `<button className="term">` with a dotted underline. On hover or focus it shows `role="tooltip"` with the definition; Escape hides it.
  - `Layout` view state: `{ kind: 'map' } | { kind: 'module'; ref: ModuleRef } | { kind: 'mission'; ref: MissionRef } | { kind: 'scratch' }`
    - The app starts on `map`.
    - `scratch` is the plan-1 screen (placeholder MissionPanel + `brouillon.sh` + terminal in `~/Forty`).
    - Crumbs: « Cours » › course title › module title › mission title; each earlier crumb is clickable.
- **CourseMap:**
  - It shows a card per course: title, summary, and a status badge for the course state:
    - `open`: « Ouvert »
    - `done`: « Fini ✓ »
    - `locked`: « 🔒 Finis {titles of required courses} pour l'ouvrir »
    - `soon`: « Bientôt »
  - Inside an open or done card, one row per module (title, state, best grade `{n}/100` if any); clicking an unlocked row opens the module.
  - Last comes a card « Brouillon » — « Un espace libre pour essayer. » → `scratch`.
  - On a catalog error it shows « Les cours n'ont pas pu être chargés. » plus a « Détail » `<details>` with the error.
- **ModuleView:**
  - Mission list with state icons (« 🔒 » / « ○ » / « ✓ ») and points; clicking an unlocked mission opens it.
  - Section « Rendu »: one sentence of explanation and a « Rendre » button. It shows each `SubmitStep` as: the command in `<code>`, its explanation, ✓/✗, and the output in a `<details>`. Then the result `message`.
  - Props: `<ModuleView module={ModuleRef} cooldownMin={number} onOpenMission(r: MissionRef) />`. Layout passes `settings.moulinetteCooldownMin`.
  - Button « Lancer la Moulinette »:
    - It is disabled, showing the cooldown copy, while `cooldownLeftMs > 0`. The countdown uses `cooldownMin` and re-renders every 30 s.
    - Outcomes:
      - `nothing` → « Tu n'as encore rien rendu. »
      - `no-git` → the no-Git copy
      - `done` → a big « {grade}/100 », then « Module validé 🎉 » or the below-50 copy
      - then two columns: « Trace » (raw `<pre>`) and « En clair » (one line per entry: ✓/✗/– + mission + simple)
  - « Historique »: past runs, newest first (local date `dd/mm/yyyy HH:MM` + grade); clicking one shows its trace in the same two columns.

- [ ] **Step 1: Write failing tests:**
  - `course-map.test.tsx`, with the fixture catalog (`toPublic(loadCatalog(fixture))`) and empty progress:
    - « Démo » shows « Ouvert »
    - « Suite » shows « 🔒 Finis Démo pour l'ouvrir »
    - row `demo00` is clickable and calls `onOpenModule({course:'demo',module:'demo00'})`
    - row `demo01` is disabled
    - a « Brouillon » card exists
    - with a run of 70 in progress, the row shows `70/100`
    - a catalog error renders « Les cours n'ont pas pu être chargés. »
  - `module-view.test.tsx`:
    - « Rendre » calls `course.submit` and lists the 3 commands
    - « Lancer la Moulinette » with a fake outcome `done` grade 50 shows `50/100`, « Module validé 🎉 », the raw trace and the « En clair » lines
    - with a last run 5 min ago and cooldown 15 the button is disabled and shows « Tu pourras relancer la Moulinette dans 10 min. »
    - outcome `nothing` shows « Tu n'as encore rien rendu. »
  - A `Markup` case in `course-map.test.tsx`: `[[fichier]]` renders a button; focus shows the tooltip with the definition; `<b>` in the text is shown literally (no element)
- [ ] **Step 2:** run → FAIL. **Step 3:** implement (JetBrains-like cards: rounded 14 px, generous padding, existing CSS variables). **Step 4:** run → PASS; typecheck clean.
- [ ] **Step 5: Commit** `feat: course map, module screen with Rendre and Moulinette, navigation`.

---

### Task 9: Mission panel, mission editor and terminal

**Files:**
- Modify:
  - `src/renderer/components/MissionPanel.tsx` (rewrite; keep the placeholder when no mission)
  - `src/renderer/components/EditorPane.tsx` — props `{ file: string }`; language from the extension: `.sh` → `shell`, `.c`/`.h` → `c`, `.py` → `python`, else `plaintext`; the header shows the base name
  - `src/renderer/components/TerminalPane.tsx` — prop `cwd?: string` passed to `pty.spawn`
  - `src/renderer/components/Layout.tsx`
  - `src/renderer/styles/global.css`
- Test: `tests/unit/mission-panel.test.tsx` (jsdom)

**Interfaces:**
- Consumes: `useCourse`, `Markup`, `FortyApi.course`.
- Produces:
  - `<MissionPanel mission?: { ref: MissionRef; info: MissionInfo; glossary: Record<string,string>; dir: string; next: MissionRef | null }; onOpen(r: MissionRef): void />`
  - In the `mission` view, Layout first awaits `course.open(ref)` → `dir`. Then:
    - `EditorPane` gets `key` = file and `file` = `${dir}/${editorFile}` (or `brouillon.sh` when `editorFile` is null).
    - `TerminalPane` gets `key` = dir and `cwd` = dir, so a new shell starts in the mission folder.
- **Panel content, top to bottom:**
  - Header « 📖 {title} ».
  - « L'idée » — `<Markup idea>`.
  - « Exemple »: each line is a `<button className="example-line">` in the code font. Clicking it toggles a bubble (`role="note"`) under the line with `<Markup explain>`; only one is open at a time.
  - « À toi ! »: checkboxes for `steps`; changes call `setSteps`, and the state comes from progress. Then « Fichier à rendre : » followed by each `rendu` name in `<code>`, and « Dossier : ~/Forty/{dir} ».
  - « 💡 Je bloque » reveals hint 1, then 2, then 3 (shown cumulatively, labelled « Indice 1 »…). After 3 the button reads « Plus d'indice » and is disabled. Revealed hints come back on reopen (from `hintsShown`).
  - « ✓ Vérifier » is disabled while running and reads « Vérification… ». It then shows the result list:
    - ✅ / ❌ + `name`
    - for a failed item: `message`, `hint` (in italics) and a `<details><summary>Détail</summary><pre>{detail}</pre>`
  - When `ok` is true: « Bravo ! Mission réussie. » and, if `next`, « Mission suivante → ».

- [ ] **Step 1: Write failing tests** with the fixture's `demo00/ex00` info:
  - the idea renders the glossary button « fichier »
  - clicking example line 1 shows its explanation; clicking line 2 hides line 1's
  - « Je bloque » ×3 calls `revealHint` 3 times and shows « Indice 3 »; the button then reads « Plus d'indice » and is disabled
  - ticking step 2 calls `setSteps(ref, [1])`
  - Vérifier with a fake failing report shows ❌, the message, the hint, and a « Détail » summary
  - a passing report shows « Bravo ! Mission réussie. » and « Mission suivante → », which calls `onOpen(next)`
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** `npx vitest run` → all PASS; typecheck clean.
- [ ] **Step 5: Commit** `feat: mission screen with example lines, glossary, steps, hints and Vérifier`.

---

### Task 10: Starter Shell content, packaging and end-to-end tests

**Files:**
- Create:
  - `content/courses.json`
  - `content/shell/{course.json,glossary.json}`, `content/shell/shell00/module.json`, `content/shell/shell00/ex00/mission.json`, `content/shell/shell00/ex01/mission.json`
  - `content/{c,git,python}/{course.json,glossary.json}` (`modules: []`, `requires: ["shell"]`, glossary `{}`)
  - `tests/unit/real-content.test.ts`, `tests/e2e/course.spec.ts`
- Modify:
  - `electron-builder.yml` — `extraResources: [{ from: content, to: content }]`
  - `tests/unit/release-config.test.ts`
  - `tests/e2e/helpers.ts` — `openScratch(page)` clicks the « Brouillon » card
  - `tests/e2e/editor.spec.ts`, `terminal.spec.ts`, `screenshots.spec.ts` and any spec that expects the editor at launch → call `openScratch` first
  - `tests/packaged/packaged.spec.ts`
- **Starter content:** our own words, Forty style, short sentences.
  - `shell00` is « Shell 00 — Premiers pas ».
  - `ex00` « Ton premier fichier » (50 pts):
    - idea « Un [[fichier]], c'est comme une feuille : on écrit dedans et on la range. »
    - example lines `echo "Salut" > mot` and `cat mot`, each explained
    - 3 steps; rendu `["z"]`; editorFile `"z"`
    - test: `z` contains exactly `"Z\n"`
    - 3 hints (hint 3 is a similar example with another letter and file)
  - `ex01` « Un script qui parle » (50 pts):
    - rendu `["bonjour.sh"]`, editorFile `"bonjour.sh"`
    - test: script `bonjour.sh` prints `"Bonjour Forty\n"`
    - 3 hints
  - Glossary terms used: `fichier`, `terminal`, `commande`, `script`.
  - These two missions are placeholders that plan 4 rewrites into the full Shell 00/01.

- [ ] **Step 1: Write failing tests:**
  - `real-content.test.ts`: `loadCatalog('content')` resolves; course order is `shell, c, git, python`; `c`, `git` and `python` are `soon`; `shell00` points sum to 100
  - `release-config.test.ts`: `electron-builder.yml` matches `/extraResources:[\s\S]*from: content/`
  - `tests/e2e/course.spec.ts` (launch with `FORTY_CONTENT=<repo>/tests/fixtures/content`):
    1. the map shows « Démo » « Ouvert » and « Suite » locked
    2. open `demo00` → `ex00`; the mission title is visible, and the terminal and editor are visible
    3. write `z` = `"Z\n"` through `window.forty.fs.writeText('demo/demo00/ex00/z', 'Z\n')`; click « Vérifier » → « Bravo ! Mission réussie. »
    4. back to the module; « Rendre » → « C'est rendu ✓ »
    5. « Lancer la Moulinette » → `50/100` and « Module validé 🎉 »
    6. the button now shows « Tu pourras relancer la Moulinette dans 15 min. »
    7. the bare repo `<userData>/vogsphere/demo/demo00.git` exists
  - `course.spec.ts` second test: a pty opened on the mission has `pwd` = the mission folder. Type `pwd` and Enter in the terminal, then expect the terminal text to contain `demo/demo00/ex00`.
  - `packaged.spec.ts`: the course map shows « Shell » (content is bundled)
- [ ] **Step 2:** `npx vitest run` → the new unit tests FAIL; `npm run test:e2e` → `course.spec.ts` FAILS.
- [ ] **Step 3:** Write the content, the builder config and the e2e helper changes.
- [ ] **Step 4:**
  - `npx vitest run` → all PASS
  - `npm run typecheck` → clean
  - `npm run test:e2e` → all PASS (screenshot tests still skipped)
  - `npm run dist` → 2 DMGs
  - `npm run test:packaged` → PASS
  - `npm run dev` → look at the map, the Shell 00 module and mission ex00 (screenshots via `SCREENSHOTS_DIR=… npx playwright test tests/e2e/screenshots.spec.ts`; extend that spec with a map, a mission and a module shot)
- [ ] **Step 5: Commit** `feat: starter Shell content bundled with the app; end-to-end course flow`.
