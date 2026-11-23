# Forty — Plan 4 : le cours Shell complet — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the real Shell course: **Shell 00 « Premiers pas »** (10 missions) and **Shell 01 « Scripts et tuyaux »** (8 missions). Every mission is written in Forty's simple style, and each one is proven passable by a model answer and failable by a typical mistake.

**Architecture:** Three parts:
- **Engine:** the test runner (plan 3) gets what the piscine-style exercises need:
  - `command` tests (run a line of shell on the student's files);
  - a `reference` expected output computed on this Mac;
  - prepared files with modes and dates, plus a setup script;
  - fake commands;
  - `tar` checks (permissions and dates survive Git inside an archive);
  - « fichiers fournis » given to the student outside the mission folder.
- **Quality gate:** a content lint (short texts, for dyslexic readers) and an answers harness. Every mission has a model answer, an empty attempt and a wrong attempt. The whole module goes through a real Git hand-in and the Moulinette to reach 100/100.
- **Content:** the 18 missions in `content/shell/`.

**Tech Stack:** existing stack. System tools used by missions: `/bin/bash`, `tar` (bsdtar), `git`, `patch`, `diff`, `find`, `id`, `ls`, `sed`, `tr`, `bc`, `awk`. All are in macOS with the Command Line Tools.

**Spec:** `docs/superpowers/specs/2026-11-22-forty-ide-design.md` — §4 (content v1: Shell complet, 2 modules, ~15–20 missions), §5 (mission screen rules), §6.3 (tests), §7 and §2 anti-goals (no wall of text, no unexplained word).

**Branch:** `plan-4-cours-shell`, cut from `plan-3-moteur-de-cours` (no earlier plan is merged; this plan needs their code).

## Global Constraints

- **Commits:** signed with the repo-local identity `Forty`. Never push, merge or publish without the user's explicit OK.
- **Our own words** (spec §4): the exercise list and order are inspired by the piscine (`waltergcc/42-Piscine` is a list reference only). We never copy official subjects or student solutions. Every subject, explanation, hint and test is written for Forty.
- **Mission text rules** (enforced by the lint in Task 2; numbers are maxima):
  - `title` ≤ 40 chars.
  - `idea`: one sentence ≤ 140 chars, with an everyday image.
  - Example: 1–4 lines; each `explain` ≤ 200 chars.
  - Steps: 3–5, each ≤ 120 chars.
  - Hints: exactly 3, each ≤ 200 chars. Hint 3 is a **similar example, never the solution**.
  - Glossary definitions ≤ 160 chars.
  - Every technical word appears as `[[mot]]` the first time in a mission (the plan-3 loader checks it is in the glossary).
- **Tone** (spec §2): « tu », short sentences, friendly, never guilt.
- **Exact copy for new runner messages:**
  - « `{archive}` n'est pas une archive tar que je peux ouvrir. »
  - « L'archive contient `{p}` en trop. »
  - « La préparation du test a échoué : ce n'est pas ta faute. Signale-le. »
  - « Ton fichier tourne depuis plus de {s} seconde(s) : il y a peut-être une boucle sans fin. » — replaces the plan-3 sentence, and fixes « 1 secondes ».
- **Given files** (« fichiers fournis ») live in `~/Forty/<course>/<module>/fournis/<mission>/`, which is **outside** the mission folder, so the Moulinette's exact-file rule never sees them. `fournis/` is in the module repo's `.gitignore`.
- **Points:** Shell 00: 10 missions × 10. Shell 01: 12, 12, 12, 12, 13, 13, 13, 13.
- **Out of scope:** SSH keys (piscine Shell00 ex03): skipped, because it touches the user's real `~/.ssh`. File-type magic (`file -m`): replaced by the `patch` mission. C/Git/Python content: plan 9.

## Review Focus

1. **Outputs that depend on this Mac** (`id` groups, `ls -l` owners and dates, `find` order): a hard-coded expected value would break on another Mac. Expected: such tests use `reference` (computed in an identical folder on the same Mac), plus `compare: "sorted-lines"` when the order is not guaranteed. Tested in Tasks 1 and 5–6: answers pass, run twice.
2. **Archives made on macOS** carry extra metadata (`com.apple.provenance` xattrs; some `tar` builds add `._name` AppleDouble entries). Expected: `tar` checks ignore `._*` entries, so a correct archive is never refused for « fichier en trop ». Tested in Task 1.
3. **The strange file name** of Shell 01 ex04 (quotes, backslash, `$`, `*`, `?`). Expected: it survives the loader, the runner, a real Git hand-in and the Moulinette's exact-name check. Tested in Task 6 through the harness's real-Git round trip.
4. **Given files and the Moulinette.** Expected: files in `fournis/` are created on open, never overwritten, never handed in (`.gitignore`) and never counted as extra. Tested in Task 1.
5. **A content mistake in a setup script** (a typo in our JSON). Expected: the student sees the « ce n'est pas ta faute » sentence, not a wrong-answer message, and the harness catches it before shipping. Tested in Task 1.

---

## File Structure

```
src/shared/course.ts                    + command/tar tests, SetupFile, given, compare, reference
src/main/course/content.ts              + validation for the new fields; hasOwn glossary; duplicate ids
src/main/course/runner.ts               + work/bin layout, setup modes/dates, setupScript, fakeCommands,
                                          command kind, reference, sorted compare, tar kind
src/main/course/rendu.ts                .gitignore also lists fournis/
src/main/course/service.ts              open() writes given files into fournis/<mission>/
src/renderer/components/MissionPanel.tsx « Fichiers fournis : … » line
tests/unit/content-lint.test.ts         text rules over content/
tests/unit/answers.test.ts              answers harness (replaces tests/unit/real-content.test.ts)
tests/fixtures/answers/shell/<module>/<mission>/{answer,wrong-*}/   model and wrong attempts
content/shell/glossary.json             full glossary
content/shell/course.json               modules: ["shell00","shell01"]
content/shell/shell00/…, content/shell/shell01/…   the 18 missions
```

---

### Task 1: Runner and loader additions

**Files:**
- Modify: `src/shared/course.ts`, `src/main/course/content.ts`, `src/main/course/runner.ts`, `src/main/course/rendu.ts`, `src/main/course/service.ts`, `src/renderer/components/MissionPanel.tsx`
- Test: `tests/unit/runner.test.ts`, `tests/unit/content.test.ts`, `tests/unit/course-service.test.ts`, `tests/unit/rendu.test.ts`, `tests/unit/mission-panel.test.tsx`

**Interfaces:**
- Produces in `course.ts`:

```ts
export type SetupFile = string | { content?: string; mode?: string; mtime?: string; dir?: true; link?: string };
interface RunOptions {             // shared by 'script' and 'command'
  args?: string[]; stdin?: string; env?: Record<string, string>;
  setup?: Record<string, SetupFile>;      // relative paths in the work dir
  setupScript?: string;                   // bash, runs in the work dir after setup, before the student's code
  fakeCommands?: Record<string, string>;  // name → bash script body, put first in PATH
  stdout?: string; reference?: string;    // exactly one of them, or neither
  compare?: 'exact' | 'sorted-lines';     // default 'exact'
  exitCode?: number; files?: FileExpect[]; timeoutMs?: number; hint?: string;
}
export type MissionTest =
  | { kind: 'file'; name: string; expect: FileExpect; hint?: string }
  | ({ kind: 'script'; name: string; script: string } & RunOptions)
  | ({ kind: 'command'; name: string; run: string; uses: string[] } & RunOptions)
  | { kind: 'tar'; name: string; archive: string; entries: FileExpect[]; only?: boolean; hint?: string };
// MissionInfo gains: given?: Record<string, string>   (file name → content)
```
- **Runner layout:**
  - Each run gets `T = mkdtemp()` with a work dir `T/w` (cwd and `HOME`) and `T/bin` for fake commands. `PATH = T/bin:` + the plan-3 safe path.
  - The student's files go into `T/w`: `[script]` for `script`, `uses` for `command`.
  - Then come `setup` files (`dir` → mkdir; `link` → symlink; else write `content`, then `mode`, then `mtime` via `utimes`, local time), then `setupScript`.
  - `script` runs `bash <script> ...args`. `command` runs `bash -c <run>` (args ignored).
- **`reference`:** before the student run, the same layout is built in a second `mkdtemp`, including copies of the student's files, so listings match. `bash -c <reference>` runs there with the same env and stdin, and its stdout is the expected output.
- **`sorted-lines`:** both outputs are split on `\n`, sorted and compared. The message on mismatch is the plan-3 stdout message.
- **A failure of `setupScript` or `reference`** (non-zero exit or timeout) → item with the « pas ta faute » copy and the raw stderr in `detail`.
- **`tar`:**
  1. `exactEntry` the archive.
  2. `tar -xpf <archive> -C T/w`. A failure gives the « pas une archive » copy.
  3. Check each `entries` FileExpect against `T/w` with the plan-3 `checkFile`.
  4. If `only`: list `tar -tf` and normalise (strip `./` and a trailing `/`, drop names whose last segment starts with `._`). Each path not covered by `entries` (or one of their parent folders) gives the « en trop » copy.
- **Loader:**
  - `command.uses` ⊆ rendu, non-empty; `tar.archive` ∈ rendu.
  - At most one of `stdout`/`reference`.
  - `given` names follow the rendu name rules.
  - Glossary lookup uses `Object.hasOwn`.
  - Duplicate module ids in a course and duplicate mission ids in a module → `ContentError`.
- **Service / rendu / panel:**
  - `ensureModuleRepo` makes sure `.gitignore` contains both `.DS_Store` and `fournis/`. It appends missing lines and keeps the student's own lines.
  - `open()` writes each `given` file to `<module>/fournis/<mission>/<name>` only if it does not exist yet.
  - `MissionPanel` shows « Fichiers fournis : » + `<code>~/Forty/<course>/<module>/fournis/<mission></code>` when `info.given` has entries.

- [ ] **Step 1: Write failing tests:**
  - **`runner.test.ts`:**
    - `command` with `uses:['midLS']`, file `midLS` = `ls -m`, `run:'bash midLS'`, `setup:{a:'',b:''}`, `reference:'ls -m'` → ok. With `midLS` = `ls` → stdout message.
    - `setup:{'f':{content:'x',mode:'600',mtime:'2026-01-02T03:04'}}`, `setupScript:'mkdir d'`, a command `ls -l f; ls -d d` with `files:[{path:'d',type:'dir'}]` → ok; `stat -f %Lp f` printed `600`.
    - `fakeCommands:{ifconfig:'echo "ether aa:bb:cc:dd:ee:ff"'}` + script `ifconfig | grep ether | cut -d" " -f2` with stdout `aa:bb:cc:dd:ee:ff\n` → ok.
    - `compare:'sorted-lines'`: reference `printf 'b\na\n'`, script `printf 'a\nb\n'` → ok; with `exact` → fails.
    - The `T/bin` folder is not visible to `find .` (reference `find . | wc -l` equals the student's).
    - `setupScript:'exit 3'` → message is the « pas ta faute » copy.
    - `tar`: make `note` (444, content `lecture seule\n`) and `tar -cf p.tar note` in the student dir. Then:
      - `entries:[{path:'note',mode:'444',content:'lecture seule\n'}], only:true` → ok;
      - the same archive with an extra `autre` → « L'archive contient `autre` en trop. »;
      - an archive with an extra `._note` entry (built with `tar -cf p.tar note ._note` from a real `._note` file) → still ok;
      - a text file named `p.tar` → « n'est pas une archive tar que je peux ouvrir. »;
      - `mtime` set with `touch -t 202606012342` before `tar` → `entries:[{path:'note',mtime:'2026-06-01T23:42'}]` ok.
    - The timeout message for `timeoutMs: 500` is « …depuis plus de 1 seconde(s) : … ».
  - **`content.test.ts`:** each of these throws `ContentError`:
    - `command.uses` naming a file outside rendu;
    - a test with both `stdout` and `reference`;
    - `tar.archive` outside rendu;
    - `[[constructor]]` in a step;
    - two missions with id `ex00` in one module;
    - `given:{'../x':'y'}`.
  - **`course-service.test.ts`:**
    - with a fixture mission given `{ 'a.txt': 'A\n' }` (add it to `tests/fixtures/content/demo/demo00/ex00/mission.json`), `open` creates `demo/demo00/fournis/ex00/a.txt` = `A\n`;
    - after editing it, a second `open` does not overwrite it;
    - after `submit`, `exportPushed` has no `fournis/` folder;
    - a Moulinette run is still 50/100 (ex00 only).
  - **`rendu.test.ts`:** an existing `.gitignore` with `mine\n` becomes `mine\n.DS_Store\nfournis/\n` (order kept, no duplicates on a second call).
  - **`mission-panel.test.tsx`:** with `given` set, the text `~/Forty/demo/demo00/fournis/ex00` is shown; without it, no « Fichiers fournis ».
- [ ] **Step 2:** `npx vitest run` → the new tests FAIL.
- [ ] **Step 3:** Implement. Keep `checkFile` shared by the `file`, `tar` and `files` checks.
- [ ] **Step 4:**
  - `npx vitest run` → all PASS (run `runner.test.ts` 3× for timing stability).
  - `npm run typecheck` → clean.
- [ ] **Step 5: Commit** `feat: command, reference, setup, fake commands and tar checks; given files`.

---

### Task 2: Content lint and answers harness

**Files:**
- Create: `tests/unit/content-lint.test.ts`, `tests/unit/answers.test.ts`, `tests/fixtures/answers/shell/shell00/ex00/{answer,wrong-majuscule}/…`
- Delete: `tests/unit/real-content.test.ts` (its checks move into `answers.test.ts`)
- Modify: `content/shell/shell00/ex00/mission.json` (`editorFile: null`: the mission is done in the terminal, and the editor must not overwrite the terminal's file)

**Interfaces:**
- Consumes: `loadCatalog`, `runChecks`, `ensureModuleRepo`, `submit`, `exportPushed`, `gradeModule`.
- **Answers layout:**
  - `tests/fixtures/answers/<course>/<module>/<mission>/answer/` holds the model files.
  - At least one `wrong-<what>/` folder holds a typical mistake.
  - A folder may hold `make.sh`. The harness copies the folder to a tmp dir, runs `bash make.sh` there (cwd = that dir, same safe env as the runner), then deletes `make.sh`. That is how binary rendus (tar archives, exact modes) are built.
- **`answers.test.ts`, for every mission of every course in `content/`:**
  - (a) an answer folder exists;
  - (b) `runChecks` on the built answer → `ok`;
  - (c) `runChecks` on an empty dir → not ok;
  - (d) each `wrong-*` → not ok, and the first failed item has a `message`;
  - (e) per module: build every answer into `<moduleDir>/<mission>/`, then `ensureModuleRepo` + `submit` + `exportPushed` into a tmp dir, then `gradeModule` → **100/100**. Use `GIT_CONFIG_GLOBAL` = empty tmp file.
  - It also keeps plan 3's checks: course order `shell, c, git, python`; c/git/python `soon` with `requires: ['shell']`; module points sum to 100.
- **`content-lint.test.ts`:** for every mission, the Global Constraints text rules, plus these. Each violation is reported as `<course>/<module>/<mission>: <rule>` so a failure names the spot.
  - `idea` ends with `.`, `!` or `?` and contains no other sentence end (`. ` followed by a capital letter);
  - every hint 3 is not identical to any line of the model answer files (a cheap « not the solution » guard).

- [ ] **Step 1:** Write both test files and the ex00 answers:
  - `answer/z` = `Z\n`;
  - `wrong-majuscule/Z` = `Z\n`.
- [ ] **Step 2:** `npx vitest run tests/unit/answers.test.ts tests/unit/content-lint.test.ts` → FAIL. ex01 (the plan-3 placeholder) has no answer yet, and the lint may flag the placeholder texts.
- [ ] **Step 3:** Delete the plan-3 placeholder mission `ex01` from `shell00` (Task 3 rewrites the module). Set ex00 `editorFile: null` and fix any lint finding in ex00. Temporarily set shell00 points to `ex00: 100`.
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5: Commit** `test: content lint and model-answer harness for every mission`.

---

### Tasks 3–6: the missions

Each mission below gives:
- **id** and **title**;
- the **concept** and an everyday image to build the idea on;
- **rendu** and **editorFile**;
- `given` when there is one;
- the **tests**, with their exact values;
- the **model answer** (what goes in `answer/`, or the `make.sh` that builds it);
- one **wrong** attempt.

The implementer writes `idea`, `example`, `steps`, `hints` and test `hint`s in French, following the text rules. New glossary words are added to `content/shell/glossary.json` in the same task.

Every task follows the same steps:
1. Write the answers and wrong attempts.
2. Run `npx vitest run tests/unit/answers.test.ts` → FAIL (missions missing).
3. Write the missions and update `module.json`.
4. Run `npx vitest run` → all PASS, and `npm run typecheck` → clean.
5. Commit.

### Task 3: Shell 00, missions ex00–ex04 (files, folders, permissions, archives)

**Files:** `content/shell/shell00/{module.json, ex00..ex04/mission.json}`, `content/shell/glossary.json`, `tests/fixtures/answers/shell/shell00/ex00..ex04/**`

`shell00/module.json`: title « Shell 00 — Premiers pas ». Missions ex00–ex04 at 20 points each for now; Task 4 sets them to 10 each.

- **ex00 « Ton premier fichier »**
  - Concept: `echo` and `>`. Image: a sheet of paper you write on.
  - rendu `["z"]`, editorFile `null`.
  - Test: `file` `z`, type file, content `"Z\n"`.
  - Answer: `z` = `Z\n`.
  - Wrong: `Z` = `Z\n`.
- **ex01 « Des tiroirs dans des tiroirs »**
  - Concept: `mkdir -p`, `cd`. Image: drawers inside a wardrobe.
  - rendu `["armoire"]`, editorFile `null`.
  - Tests (`file`):
    - `armoire/chaussettes` (dir);
    - `armoire/pulls` (dir);
    - `armoire/chaussettes/rouge` content `"chaude\n"`.
  - Answer: those entries.
  - Wrong: `armoire/Chaussettes/rouge`.
- **ex02 « Un fichier protégé »**
  - Concept: `chmod`, `ls -l`, and `tar -cf` to keep permissions in the hand-in. Image: a padlock on a notebook.
  - rendu `["protege.tar"]`, editorFile `null`.
  - Test `tar` `protege.tar`, `only: true`: entry `note`, type file, content `"lecture seule\n"`, mode `"444"`.
  - Answer `make.sh`: `echo "lecture seule" > note; chmod 444 note; tar -cf protege.tar note; rm -f note`
  - Wrong `make.sh`: the same with mode 644.
- **ex03 « Remonter le temps »**
  - Concept: `touch -t`, file size in bytes (`ls -l`). Image: a date stamp on a letter.
  - rendu `["temps.tar"]`, editorFile `null`.
  - Test `tar` `temps.tar`, `only: true`: entry `souvenir`, size `42`, mtime `"2026-06-01T23:42"`, mode `"644"`.
  - Answer `make.sh`: write 41 chars + `\n` to `souvenir`, `chmod 644`, `touch -t 202606012342 souvenir`, `tar -cf temps.tar souvenir`, `rm -f souvenir`.
  - Wrong: size 43.
- **ex04 « Un paquet de surprises »**
  - Concept: several entries in one archive: a folder, a private file, a shortcut (`ln -s`). Image: a gift box with a note pointing to a hidden gift.
  - rendu `["paquet.tar"]`, editorFile `null`.
  - Test `tar` `paquet.tar`, `only: true`:
    - `boite` dir, mode `"755"`;
    - `boite/cadeau` file, mode `"600"`, content `"surprise\n"`;
    - `raccourci` symlink, linkTarget `"boite/cadeau"`.
  - Answer `make.sh` builds those and runs `tar -cf paquet.tar boite raccourci`.
  - Wrong: the symlink points to `cadeau`.

- [ ] Steps 1–4 as above.
- [ ] **Commit** `content: Shell 00 missions ex00–ex04`.

### Task 4: Shell 00, missions ex05–ex09 (options, Git, find, diff)

**Files:** `content/shell/shell00/{module.json, ex05..ex09/mission.json}`, `content/shell/glossary.json`, `tests/fixtures/answers/shell/shell00/ex05..ex09/**`

`module.json`: ten missions, 10 points each.

- **ex05 « Les bonnes options »**
  - Concept: options of `ls`, i.e. `-m -p -t` (commas, `/` after folders, newest first). Image: settings on a camera.
  - rendu `["midLS"]`, editorFile `"midLS"`.
  - Test `command`, `uses: ["midLS"]`, `run: "bash midLS"`:
    - setupScript: `mkdir dossier; touch -t 202601010000 vieux; touch -t 202602010000 dossier; touch -t 202603010000 recent; touch .cache`
    - `reference: "ls -mpt"`
  - Answer `midLS` = `ls -mpt\n`.
  - Wrong: `ls -m\n`.
- **ex06 « Les 5 derniers souvenirs »**
  - Concept: `git log` and its format option. Image: a diary's last pages.
  - rendu `["git_commit.sh"]`, editorFile `"git_commit.sh"`.
  - Test `script`:
    - setupScript: a repo with 6 commits. Export fixed `GIT_AUTHOR_NAME/EMAIL/DATE` and `GIT_COMMITTER_*`, then `git init -q`, then, for i in 1–6, `echo $i > f; git add f; git commit -qm "jour $i"`.
    - `reference: "git log -5 --format=%H"`
  - Answer: `git log -5 --format=%H\n`.
  - Wrong: `git log -5 --oneline`.
- **ex07 « Ce que Git ne voit pas »**
  - Concept: `.gitignore` and listing ignored files. Image: a « ne pas déranger » sign.
  - rendu `["git_ignore.sh"]`, editorFile `"git_ignore.sh"`.
  - Test `script`, `compare: "sorted-lines"`:
    - setupScript: `git init -q`; `.gitignore` with `*.log` and `cache/`; files `a.log`, `cache/x`, `garde.txt`.
    - `reference: "git ls-files --others --ignored --exclude-standard"`
  - Answer: that command.
  - Wrong: `git status --short`.
- **ex08 « Faire le ménage »**
  - Concept: `find` with `-name`, `-o`, `-print`, `-delete`. Image: tidying a room, throwing away scraps.
  - rendu `["clean"]`, editorFile `"clean"`.
  - Test `command`, `uses: ["clean"]`, `run: "bash clean"`, `compare: "sorted-lines"`:
    - setup files: `brouillon~`, `#note#`, `dos/#x#`, `dos/y~`, `garde.txt`, `#pas-fini`
    - `reference: "find . -type f \\( -name '*~' -o -name '#*#' \\) -print -delete"`
    - `files`: `garde.txt` exists; `#pas-fini` exists; `brouillon~`, `#note#`, `dos/y~` exist: false.
  - Answer `clean` = `find . -type f \( -name '*~' -o -name '#*#' \) -print -delete\n`.
  - Wrong: the same without `-delete`.
- **ex09 « Réparer avec un patch »**
  - Concept: `diff` makes a list of changes, `patch` applies it. Image: an errata sheet for a book.
  - rendu `["sw.diff"]`, editorFile `null`.
  - `given`:
    - `a` = `"le chat\ndort\nsur le lit\n"`
    - `b` = `"le chat\nmange\nsur le lit\nen silence\n"`
  - Test `command`, `uses: ["sw.diff"]`, `setup: {a: <a>}`, `run: "patch -s -o resultat a sw.diff"`, `files: [{path:"resultat", content: <b>}]`.
  - Answer `make.sh`: write `a` and `b`, then `diff a b > sw.diff; rm a b`.
  - Wrong: `diff b a > sw.diff` (backwards).
  - The steps tell the student to work from the « Fichiers fournis » folder and copy `sw.diff` into the mission folder.

- [ ] Steps 1–4 as above.
- [ ] **Commit** `content: Shell 00 missions ex05–ex09`.

### Task 5: Shell 01, missions ex00–ex03 (variables, find, pipes)

**Files:** `content/shell/course.json` (`modules: ["shell00","shell01"]`), `content/shell/shell01/{module.json, ex00..ex03/mission.json}`, `content/shell/glossary.json`, `tests/fixtures/answers/shell/shell01/ex00..ex03/**`

`shell01/module.json`: title « Shell 01 — Scripts et tuyaux ». ex00–ex03 at 25 each for now; Task 6 sets the final points.

- **ex00 « Tes groupes »**
  - Concept: a variable (`$FT_USER`), `id -Gn`, a pipe `|` into `tr`. Image: badges of the clubs you belong to.
  - rendu `["print_groups.sh"]`, editorFile `"print_groups.sh"`.
  - Two `script` tests: `env:{FT_USER:"root"}` and `env:{FT_USER:"nobody"}`, both with `reference: "id -Gn $FT_USER | tr ' ' ','"`.
  - Answer: `id -Gn $FT_USER | tr ' ' ','`.
  - Wrong: `id -Gn $FT_USER` (spaces left).
- **ex01 « Trouver les scripts »**
  - Concept: `find -name`, removing a path and an extension with `sed` (or `basename`). Image: looking for every recipe card in a cookbook pile.
  - rendu `["find_sh.sh"]`, editorFile `"find_sh.sh"`.
  - Test `script`, `compare: "sorted-lines"`:
    - setup: `a.sh`, `dos/b.sh`, `dos/sous/c.sh`, `d.txt`, `e.sh.txt`
    - `reference: "find . -name '*.sh' | sed 's|.*/||' | sed 's|\\.sh$||'"` (the student's own `find_sh.sh` is listed too, as at the piscine).
  - Answer: that line.
  - Wrong: without the second `sed`.
- **ex02 « Compter tout »**
  - Concept: `find`, `wc -l`, removing spaces. Image: counting all the items in a box, box included.
  - rendu `["count_files.sh"]`, editorFile `"count_files.sh"`.
  - Test `script`:
    - setup: `a`, `b`, `dos/c`, `dos/sous/d`
    - `reference: "find . | wc -l | tr -d ' '"`
  - Answer: that line.
  - Wrong: `ls | wc -l`.
- **ex03 « Les adresses MAC »**
  - Concept: `grep` and `cut` on a command's output. Image: reading only the addresses on a pile of envelopes.
  - rendu `["MAC.sh"]`, editorFile `"MAC.sh"`.
  - Test `script`:
    - `fakeCommands: {ifconfig: <prints a fixed 3-interface sample, with ether lines a4:83:e7:01:02:03, 00:1c:42:aa:bb:cc, de:ad:be:ef:00:01>}`
    - `stdout: "a4:83:e7:01:02:03\n00:1c:42:aa:bb:cc\nde:ad:be:ef:00:01\n"`
  - Answer: `ifconfig | grep ether | sed 's/.*ether //' | cut -d' ' -f1`.
  - Wrong: `ifconfig | grep ether`.

- [ ] Steps 1–4 as above.
- [ ] **Commit** `content: Shell 01 missions ex00–ex03`.

### Task 6: Shell 01, missions ex04–ex07 (quoting, filters, a small challenge)

**Files:** `content/shell/shell01/{module.json, ex04..ex07/mission.json}`, `content/shell/glossary.json`, `tests/fixtures/answers/shell/shell01/ex04..ex07/**`

`module.json`: points ex00–ex03 = 12, ex04–ex07 = 13.

- **ex04 « Un nom impossible »**
  - Concept: quotes and `\` to protect special characters, and `echo -n` (no newline). Image: writing a name with odd letters on a label without the printer misreading it.
  - The file name is the 18 characters `"\?$*'MaRViN'*$?\"`: double quote, backslash, `?`, `$`, `*`, single quote, `MaRViN`, single quote, `*`, `$`, `?`, backslash, double quote. In the JSON it is `"\"\\?$*'MaRViN'*$?\\\""`.
  - rendu `[<that name>]`, editorFile `null`.
  - Test `file`: that path, content `"42"`, size 2.
  - Answer `make.sh` uses `printf 42 > '"\?$*'\''MaRViN'\''*$?\"'`.
  - Wrong: content `"42\n"`.
  - The harness's real-Git round trip (Task 2 (e)) is what covers Review Focus 3.
- **ex05 « Une ligne sur deux »**
  - Concept: filtering lines with `sed -n 'p;n'` (or `awk 'NR%2==1'`). Image: reading every other step on a staircase.
  - rendu `["skip.sh"]`, editorFile `"skip.sh"`.
  - Test `script`:
    - setup: files `a b c d e`, each `{content:'', mtime:'2026-01-01T10:00'}`
    - `reference: "ls -l | sed -n 'p;n'"`
  - Answer: that line.
  - Wrong: `ls -l | sed -n 'n;p'`.
- **ex06 « Lire un annuaire »**
  - Concept: a pipeline of filters, reading a passwd-like list from the keyboard input (stdin). The steps are:
    1. drop lines starting with `#`;
    2. keep every second line, starting from the 2nd;
    3. keep the login (before `:`) and reverse it (`rev`);
    4. sort in reverse order;
    5. keep lines `$FT_LINE1` to `$FT_LINE2`;
    6. join them with `, ` and end with `.`, no newline.
  - Image: an assembly line where each worker does one small job.
  - rendu `["r_dwssap.sh"]`, editorFile `"r_dwssap.sh"`.
  - Two `script` tests:
    - stdin: a 12-line fake passwd with 2 comment lines (`alice`, `bob`, `chloe`, `david`, `emma`, `farid`, `gaelle`, `hugo`, `ines`, `jules`, ending with `:x:…`);
    - env `{FT_LINE1:"2",FT_LINE2:"4"}` and `{FT_LINE1:"1",FT_LINE2:"9"}`;
    - `reference`: the model pipeline.
  - **Hand-checked value** (a third test with a static `stdout`): `FT_LINE1=1 FT_LINE2=2` → `"seluj, oguh."`.
    - Without comments, every second line from the 2nd: `bob, david, farid, hugo, jules`.
    - Reversed: `bob, divad, diraf, oguh, seluj`.
    - Sorted in reverse (`LC_ALL=C`): `seluj, oguh, divad, diraf, bob`.
    - Lines 1–2, joined: `seluj, oguh.`
  - Answer: `grep -v '^#' | sed -n 'n;p' | cut -d: -f1 | rev | sort -r | sed -n "${FT_LINE1},${FT_LINE2}p" | paste -sd, - | sed 's/,/, /g' | tr -d '\n' | sed 's/$/./'`
  - Wrong: without `sort -r`.
- **ex07 « Les bases bizarres »** — the module's challenge, marked « Défi » in its title.
  - Concept: a number written with other digits; `tr` to translate the digits, `bc` to add and to write the sum in base 13. Image: a secret code where each symbol stands for a digit.
  - Bases:
    - `FT_NBR1` uses the digits `'\"?!` (values 0–4);
    - `FT_NBR2` uses `mrdoc` (0–4);
    - the output uses `gtaio luSnemf` (0–12, the 6th digit is a space).
  - rendu `["add_chelou.sh"]`, editorFile `"add_chelou.sh"`.
  - Tests (`script`, each with env `FT_NBR1`/`FT_NBR2`):
    - **hand-checked:** `FT_NBR1='!!'` (= 24), `FT_NBR2='c'` (= 4) → 28 = 2×13+2 → stdout `"aa\n"`;
    - `FT_NBR1='?'` (= 3), `FT_NBR2='d'` (= 2) → 5 → stdout `" \n"`;
    - one more pair with `reference` = the model answer.
  - Answer: `echo "$FT_NBR1 + $FT_NBR2" | tr "'\\\\\"?!" '01234' | tr 'mrdoc' '01234' | xargs echo 'obase=13; ibase=5;' | bc | tr '0123456789ABC' 'gtaio luSnemf'`
  - Wrong: `obase=10`.

- [ ] Steps 1–4 as above.
- [ ] **Commit** `content: Shell 01 missions ex04–ex07`.

---

### Task 7: The course in the real app

**Files:**
- Modify: `tests/e2e/screenshots.spec.ts` (shots of the Shell 01 module and of mission ex04 with « Fichiers fournis » visible), `tests/packaged/packaged.spec.ts`
- Create: `tests/e2e/shell-course.spec.ts`

- [ ] **Step 1:** Write the failing tests:
  - **`tests/e2e/shell-course.spec.ts`** (real `content/`):
    1. The map shows `Shell 00 — Premiers pas`, and `Shell 01 — Scripts et tuyaux` locked.
    2. Open `shell00/ex00`. In the terminal, type `echo "Z" > z`, then click « Vérifier » → « Bravo ! Mission réussie. ».
    3. « Mission suivante → » opens ex01.
    4. Open ex09 (needs ex00–ex08 done: write `missions` as done into `<userData>/progress.json` before launch). « Fichiers fournis » is shown and `<home>/shell/shell00/fournis/ex09/a` exists.
  - **`packaged.spec.ts`:** the Shell card lists both modules.
- [ ] **Step 2:** `npm run test:e2e` → `shell-course.spec.ts` FAILS where content or UI is missing (if it passes at once, record it: Tasks 1–6 already built it).
- [ ] **Step 3:** Fix what fails.
- [ ] **Step 4:**
  - `npx vitest run`, `npm run typecheck` and `npm run test:e2e` → all PASS.
  - `npm run dist` → 2 DMGs; `npm run test:packaged` → PASS.
  - Take screenshots with `SCREENSHOTS_DIR=…` and **look at them**: map, module, a tar mission, ex04 of Shell 01. Check that texts are short and nothing is cut.
- [ ] **Step 5: Commit** `test: the Shell course end to end in the app`.
