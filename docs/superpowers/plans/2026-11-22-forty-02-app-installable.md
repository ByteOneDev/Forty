# Forty — Plan 2 : l'app installable — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Forty becomes a real Mac app: a pixel-F logo, a `.dmg` built by GitHub Actions on each `vX.Y.Z` tag, and an in-app updater that finds new GitHub Releases, downloads the right `.dmg`, checks its SHA-256 and guides the 3-step replacement.

**Architecture:** Packaging is electron-builder (config file + GitHub Actions workflow). The updater lives in `src/main/update/` as small pure modules (version compare, release parsing, checksum parsing, download+verify) with injected `fetch`/`open` so they are unit-tested without network; a thin service wires timers and IPC. The renderer gets a banner and a « Mises à jour » section in Réglages. Brand assets are SVG sources rendered to PNG by a small Electron script.

**Tech Stack:** existing stack from plan 1 + electron-builder 26.x, GitHub Actions (`macos-latest`), Node `crypto` (SHA-256), macOS `hdiutil`/`codesign` for checks.

**Spec:** `docs/superpowers/specs/2026-11-22-forty-ide-design.md` — section 14 (and §15 step 2).

**Branch:** `plan-2-app-installable`, cut from `plan-1-squelette` (plan 1 is not merged into `main`; this plan needs its code).

## Global Constraints

- Repo: `ByteOneDev/Forty` (public). Latest release API: `https://api.github.com/repos/ByteOneDev/Forty/releases/latest`, header `User-Agent: Forty-updater`, no token.
- `appId: io.github.byteonedev.forty`, `productName: Forty`, first release version `0.1.0`.
- **No Apple Developer account**: no Developer ID signing, no notarization. The app is **ad-hoc signed** (`mac.identity: "-"`), otherwise arm64 builds refuse to start.
- DMG files: `Forty-${version}-arm64.dmg` and `Forty-${version}-x64.dmg` (two DMGs instead of a universal one: node-pty is a native module and universal merging of native binaries is fragile — spec §14.1 left this to the builder). Each release also carries `SHA256SUMS.txt` (`shasum -a 256` format: `<hex>  <file>`).
- First-launch instructions (macOS 15+ removed right-click → Ouvrir for unsigned apps): « 1re ouverture : Réglages Système › Confidentialité et sécurité › Ouvrir quand même ». Shown in the DMG background and in the release notes template.
- Update checks: at launch (after 10 s) and every 24 h; never throws to the user on network failure (silent, logged). Manual « Chercher une mise à jour » shows « Forty est à jour » or the banner. Auto check can be turned off (`Settings.autoUpdateCheck`, default `true`).
- Download goes to `~/Downloads` (env `FORTY_DOWNLOADS` overrides, tests); the file is deleted if the SHA-256 does not match, and the user sees « Le fichier téléchargé est abîmé. Réessaie plus tard. ».
- Test hooks by env only (like plan 1): `FORTY_UPDATE_FEED` (base URL replacing the GitHub API URL), `FORTY_DOWNLOADS`.
- Logo C1 « Escalier » (spec §14.4): mark viewBox `0 0 92 102`; full pixels 12×12 on a 15 px pitch at `(15c, 15r)` for: row 0 cols 1–4; col 0 rows 1–6; row 3 cols 1–3. Half pixels 6×6 at `(6,6)` and `(60,45)`. Cursor rect `x=80 y=75 w=12 h=27`. F pixels white `#ffffff` on `#0b0b0c`; cursor `#a98bf5` in the app icon, `var(--accent)` in the UI; F uses `var(--text)` in the UI.
- UI copy French, short, friendly (spec §2).
- « Jamais pendant un examen » (spec §14.3): exams do not exist yet; the exam plan will add the guard to `UpdateService` (nothing to do here).

## Review Focus

1. **GitHub unreachable, rate-limited (403) or returns HTML/garbage** → no banner, no crash, no error popup on automatic checks; manual check says « Impossible de vérifier pour l'instant. ». Test in Task 3.
2. **A release without a DMG for this Mac's architecture, or without `SHA256SUMS.txt`** → treated as « no update » (never offer a download we cannot verify). Test in Task 2.
3. **Version strings with a `v` prefix, pre-releases (`0.2.0-beta.1`) or drafts** → `v0.2.0` == `0.2.0`; pre-releases and drafts are never offered. Test in Task 2.
4. **Download interrupted or hash mismatch** → partial/bad file removed, clear message, retry possible. Test in Task 3.
5. **Packaged app** (asar) **cannot load node-pty** → the terminal works in the real `.app`, not only in dev. Test in Task 6 (`test:packaged`).

---

## File Structure

```
assets/brand/forty-mark.svg          the C1 mark (source of truth)
assets/brand/app-icon.svg            1024 icon: squircle + mark
assets/brand/dmg-background.svg      540×380 DMG background with arrow + first-launch text
scripts/render-assets.cjs            Electron script: SVG → build/icon.png, build/background.png, build/background@2x.png
build/                               generated PNGs (committed)
electron-builder.yml                 packaging config
scripts/release.sh                   bump version + tag (does not push)
docs/release-notes/0.1.0.md          first release notes
.github/workflows/release.yml        tag → build DMGs → SHA256SUMS → GitHub Release
src/shared/types.ts                  + UpdateInfo, Settings.autoUpdateCheck, FortyApi.app/update, IPC names
src/shared/settings.ts               + autoUpdateCheck default/normalize
src/main/update/version.ts           parseVersion, isNewer
src/main/update/release.ts           parseSha256Sums, pickRelease
src/main/update/checker.ts           checkForUpdate
src/main/update/downloader.ts        downloadAndVerify
src/main/update/service.ts           UpdateService (timers, IPC)
src/renderer/components/FortyMark.tsx
src/renderer/components/UpdateBanner.tsx
src/renderer/components/SettingsDialog.tsx  + « Mises à jour » section
tests/unit/update-*.test.ts, tests/unit/forty-mark.test.tsx
tests/e2e/update.spec.ts             fake feed served by a local http server
tests/packaged/packaged.spec.ts      launches the built Forty.app
playwright.packaged.config.ts
```

---

### Task 1: Logo and brand assets

**Files:**
- Create: `assets/brand/forty-mark.svg`, `assets/brand/app-icon.svg`, `assets/brand/dmg-background.svg`, `scripts/render-assets.cjs`, `build/icon.png`, `build/background.png`, `build/background@2x.png`, `src/renderer/components/FortyMark.tsx`
- Modify: `src/renderer/components/TopBar.tsx` (replace `.topbar-logo-dot` by `<FortyMark size={22} />`), `src/renderer/styles/global.css` (remove `.topbar-logo-dot`), `package.json` (script `assets`)
- Test: `tests/unit/forty-mark.test.tsx`

**Interfaces:**
- Produces: `<FortyMark size?: number /> ` → `<svg role="img" aria-label="Forty" viewBox="0 0 92 102">` with 14 `rect.forty-px` (12 full + 2 half pixels) filled `var(--text)` and one `rect.forty-cursor` filled `var(--accent)`; height = `size`, width = `size * 92 / 102`.
- Produces: `npm run assets` = `electron scripts/render-assets.cjs` → writes `build/icon.png` (1024×1024, transparent outside the squircle), `build/background.png` (540×380), `build/background@2x.png` (1080×760). Renders each SVG in an offscreen `BrowserWindow` (`transparent: true`) and `capturePage()`.
- `app-icon.svg`: 1024 canvas, rounded rect `x=100 y=100 w=824 h=824 rx=185` fill `#0b0b0c`; mark scaled ×4.1 translated to `(323,303)`.
- `dmg-background.svg`: background `#15172a`; icon slots at (140,190) and (400,190) (electron-builder `contents` uses the same points); arrow between them in `#a98bf5`; text in Inter-like system font `#cdd3f5`: « Glisse Forty dans Applications » (top) and the first-launch sentence from Global Constraints (bottom, 13 px, `#8f97c2`).

- [ ] **Step 1: Write the failing test** `tests/unit/forty-mark.test.tsx` (jsdom): renders `<FortyMark size={51} />`; `getByRole('img', { name: 'Forty' })`; `container.querySelectorAll('rect.forty-px').length === 14`; exactly one `rect.forty-cursor`; svg `height === '51'`, `width === '46'`.
- [ ] **Step 2:** `npx vitest run tests/unit/forty-mark.test.tsx` → FAIL (module missing).
- [ ] **Step 3:** Write `forty-mark.svg` with the geometry from Global Constraints, then `FortyMark.tsx` with the same geometry, and swap it into `TopBar`.
- [ ] **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** Write the two other SVGs and `render-assets.cjs`; run `npm run assets`; verify with `sips -g pixelWidth -g pixelHeight build/icon.png build/background.png build/background@2x.png` → 1024/1024, 540/380, 1080/760. Look at `build/icon.png` and `build/background.png` (Read the images) to check they match the chosen logo.
- [ ] **Step 6: Commit** `feat: Forty logo (pixel F + cursor) and brand assets`.

---

### Task 2: Pure update logic (versions, releases, checksums)

**Files:**
- Create: `src/main/update/version.ts`, `src/main/update/release.ts`
- Modify: `src/shared/types.ts`
- Test: `tests/unit/update-version.test.ts`, `tests/unit/update-release.test.ts`

**Interfaces:**
- Produces in `types.ts`:

```ts
export type Arch = 'arm64' | 'x64';
export interface UpdateInfo {
  version: string;        // without "v"
  notes: string;          // release body, plain text
  dmgName: string; dmgUrl: string; sha256: string; // lower-case hex
  pageUrl: string;        // html_url of the release
}
```
- Produces: `parseVersion(v: string): [number, number, number] | null` (accepts optional `v`, rejects pre-release/build suffixes → `null`); `isNewer(candidate: string, current: string): boolean` (false if either unparsable).
- Produces: `parseSha256Sums(text: string): Map<string, string>` (lines `<64 hex>  <name>`, also single-space and `*name`; ignores junk lines; keys = file names, values lower-case); `pickRelease(json: unknown, arch: Arch, sums: Map<string,string> | null): UpdateInfo | null` and `findSumsUrl(json: unknown): string | null`.
- `pickRelease` returns null when: not an object, `draft` or `prerelease` true, tag unparsable, no asset named `Forty-<ver>-<arch>.dmg`, `sums` null or without that file's hash.

- [ ] **Step 1: Write failing tests:**
  - `parseVersion('v0.2.0')` → `[0,2,0]`; `parseVersion('0.2.0-beta.1')` → `null`; `parseVersion('banana')` → `null`
  - `isNewer('0.10.0','0.9.9')` true; `isNewer('v0.2.0','0.2.0')` false; `isNewer('0.1.0','0.2.0')` false; `isNewer('x','0.1.0')` false
  - `parseSha256Sums` on `"<a×64>  Forty-0.2.0-arm64.dmg\n<b×64> *Forty-0.2.0-x64.dmg\njunk"` → 2 entries, correct names
  - fixture `release(tag='v0.2.0', assets=[arm64 dmg, x64 dmg, SHA256SUMS.txt], body='Quoi de neuf')`: `pickRelease(fx,'arm64',sums)` → `{ version:'0.2.0', dmgName:'Forty-0.2.0-arm64.dmg', dmgUrl: <its browser_download_url>, sha256: a×64, notes:'Quoi de neuf', pageUrl }`; `'x64'` picks the x64 asset
  - returns `null` for: `prerelease: true`; `draft: true`; missing arm64 asset; `sums === null`; sums without the arm64 file; `json = '<html>'`
  - `findSumsUrl(fx)` → URL of `SHA256SUMS.txt`; `null` when absent
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS.
- [ ] **Step 5: Commit** `feat: update logic for versions, releases and checksums`.

---

### Task 3: Checking and downloading updates

**Files:**
- Create: `src/main/update/checker.ts`, `src/main/update/downloader.ts`
- Test: `tests/unit/update-checker.test.ts`, `tests/unit/update-downloader.test.ts`

**Interfaces:**
- Consumes: Task 2 functions and `UpdateInfo`.
- Produces:

```ts
type FetchLike = (url: string, init?: { headers?: Record<string,string>; signal?: AbortSignal }) => Promise<Response>;
export type CheckResult = { status: 'update'; info: UpdateInfo } | { status: 'up-to-date' } | { status: 'error' };
export async function checkForUpdate(deps: { fetch: FetchLike; feedUrl: string; currentVersion: string; arch: Arch }): Promise<CheckResult>;
export class CorruptDownloadError extends Error {} // message: 'Le fichier téléchargé est abîmé. Réessaie plus tard.'
export async function downloadAndVerify(deps: { fetch: FetchLike }, info: UpdateInfo, destDir: string): Promise<string>; // returns the file path
```
- `feedUrl` is the full "latest release" URL. Every request sends `User-Agent: Forty-updater` and has a 15 s timeout (`AbortSignal.timeout`). Any thrown error, non-2xx status or invalid JSON → `{ status: 'error' }`. A valid newer release → `'update'`; valid but not newer, or `pickRelease` null → `'up-to-date'`.
- `downloadAndVerify` streams the body to `<destDir>/<dmgName>.part`, hashes while writing, renames to `<dmgName>` if the hash matches, otherwise deletes the `.part` and throws `CorruptDownloadError`. A failed/aborted stream also deletes the `.part` and rethrows.

- [ ] **Step 1: Write failing tests** with a fake `fetch` built from `new Response(...)`:
  - newer release + sums → `{ status:'update', info.version:'0.2.0' }`; request headers include `User-Agent: Forty-updater`
  - same version → `'up-to-date'`; fetch rejects → `'error'`; status 403 → `'error'`; body `<html>` → `'error'`; sums URL 404 → `'up-to-date'` (no verifiable download)
  - download with matching hash → returns `join(dir, dmgName)`, file content equals the bytes, no `.part` left
  - mismatching hash → rejects with `CorruptDownloadError`, directory empty
  - body stream errors halfway (a `ReadableStream` that errors after one chunk) → rejects, directory empty
- [ ] **Step 2:** run → FAIL. **Step 3:** implement (`crypto.createHash('sha256')`, `fs.createWriteStream`, `Readable.fromWeb`). **Step 4:** run → PASS.
- [ ] **Step 5: Commit** `feat: check and download updates with SHA-256 verification`.

---

### Task 4: Update service, banner and Réglages section

**Files:**
- Create: `src/main/update/service.ts`, `src/renderer/components/UpdateBanner.tsx`
- Modify: `src/shared/types.ts`, `src/shared/settings.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/components/Layout.tsx`, `src/renderer/components/SettingsDialog.tsx`, `src/renderer/styles/global.css`
- Test: `tests/unit/settings.test.ts` (extend), `tests/unit/update-service.test.ts`, `tests/e2e/update.spec.ts`

**Interfaces:**
- Consumes: `checkForUpdate`, `downloadAndVerify`, `CorruptDownloadError`.
- Produces: `Settings.autoUpdateCheck: boolean` (default `true`; non-boolean → `true`). `FortyApi` gains:

```ts
app: { version(): Promise<string> };
update: {
  check(): Promise<CheckResult>;                       // manual check, also emits 'available' if update
  download(): Promise<{ ok: true; path: string } | { ok: false; message: string }>;
  onAvailable(cb: (info: UpdateInfo) => void): () => void;
};
```
  IPC names: `app:version`, `update:check`, `update:download`, event `update:available`.
- `class UpdateService { constructor(deps: { check: () => Promise<CheckResult>; download: (info: UpdateInfo) => Promise<string>; open: (path: string) => Promise<unknown>; notify: (info: UpdateInfo) => void; autoEnabled: () => Promise<boolean>; now?: () => number }); start(): void; stop(): void; checkNow(): Promise<CheckResult>; downloadLatest(): Promise<{ok:true;path:string}|{ok:false;message:string}> }` — `start()` schedules the first auto check after 10 000 ms then every 86 400 000 ms (fake timers in tests); an auto check runs only if `autoEnabled()`; on `'update'` it stores the info and calls `notify`. `downloadLatest()` without a stored update → `{ ok:false, message:'Aucune mise à jour à télécharger.' }`; on success calls `open(path)`; `CorruptDownloadError` → its message; other errors → « Le téléchargement a échoué. Réessaie plus tard. ».
- Wiring in `index.ts`: `feedUrl = process.env.FORTY_UPDATE_FEED ?? GitHub URL`; `destDir = process.env.FORTY_DOWNLOADS ?? app.getPath('downloads')`; `open = shell.openPath`; `arch = process.arch === 'arm64' ? 'arm64' : 'x64'`; `currentVersion = app.getVersion()`; IPC handlers go through the plan-1 `handle()` guard.
- `UpdateBanner` (top of `.workspace`, rounded, `surface-alt`, accent left icon): « Nouvelle version {v} disponible » + collapsible « Quoi de neuf » (notes as plain text, `white-space: pre-wrap`) + buttons « Mettre à jour » (primary) / « Plus tard » (hides until next launch). While downloading: « Téléchargement… » and buttons disabled. After success, the banner becomes the 3 steps: « 1. Quitte Forty  2. Glisse Forty dans Applications  3. Choisis « Remplacer » ». On failure: the message + « Réessayer ».
- Réglages section « Mises à jour »: « Version {x} »; button « Chercher une mise à jour » → shows « Forty est à jour ✓ », the banner, or « Impossible de vérifier pour l'instant. »; checkbox « Vérifier automatiquement » bound to `autoUpdateCheck`.

- [ ] **Step 1: Write failing unit tests:** settings default `autoUpdateCheck: true`, `normalizeSettings({autoUpdateCheck:'no'}).autoUpdateCheck === true`, `false` kept; `UpdateService` with fake timers: no check before 10 s; one check at 10 s; next at +24 h; no check when `autoEnabled` false; `notify` called once with the info; `downloadLatest` maps `CorruptDownloadError`, generic error and "no update" to the exact messages above and calls `open` on success.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement settings + service. **Step 4:** run → PASS.
- [ ] **Step 5: Write failing e2e** `tests/e2e/update.spec.ts`: start a local `http.createServer` serving `/latest` (release JSON tag `v9.9.9`, assets pointing back to the server for `Forty-9.9.9-arm64.dmg`, `Forty-9.9.9-x64.dmg`, `SHA256SUMS.txt` with the real hashes of small fake files); launch with `FORTY_UPDATE_FEED=http://127.0.0.1:<port>/latest`, `FORTY_DOWNLOADS=<tmp>`; open Réglages → « Chercher une mise à jour » → banner « Nouvelle version 9.9.9 disponible » visible; « Plus tard » hides it. Second test: server returns 500 → « Impossible de vérifier pour l'instant. ». Third test: Réglages shows « Version 0.1.0 ». (The download + open path is covered by unit tests: e2e must not open Finder.)
- [ ] **Step 6:** implement preload, IPC, banner, Réglages section. Run `npm run test:e2e` → all PASS, `npm test`, `npm run typecheck`.
- [ ] **Step 7: Commit** `feat: in-app update banner and settings`.

---

### Task 5: Packaging config and release pipeline

**Files:**
- Create: `electron-builder.yml`, `scripts/release.sh`, `docs/release-notes/0.1.0.md`, `.github/workflows/release.yml`
- Modify: `package.json` (devDependency `electron-builder@26`, scripts `dist`, `release`, version `0.1.0`), `.gitignore` (`dist/`)
- Test: `tests/unit/release-config.test.ts`

**Interfaces:**
- `electron-builder.yml`: `appId`, `productName` from Global Constraints; `directories.output: dist`; `files: ["out/**", "package.json"]`; `asarUnpack: ["**/node_modules/node-pty/**"]`; `mac: { target: [{ target: dmg, arch: [arm64, x64] }], category: public.app-category.education, icon: build/icon.png, identity: "-", hardenedRuntime: false }`; `dmg: { artifactName: "Forty-${version}-${arch}.dmg", background: build/background.png, window: { width: 540, height: 380 }, contents: [{ x: 140, y: 190 }, { x: 400, y: 190, type: link, path: /Applications }] }`; `publish: null`.
- `npm run dist` = `electron-vite build && electron-builder --mac --publish never`.
- `scripts/release.sh <x.y.z>`: fails unless the tree is clean, on a branch, and `docs/release-notes/<x.y.z>.md` exists; runs `npm version <x.y.z> -m "release: v%s"` (creates tag `v<x.y.z>`); prints the push command `git push --follow-tags`. It never pushes.
- Workflow `release.yml`: `on: push: tags: ['v*']`; `permissions: contents: write`; job on `macos-latest`: checkout, `actions/setup-node` (`node-version: 26`, cache npm), `npm ci`, `npx vitest run`, `npm run dist`, `cd dist && shasum -a 256 Forty-*.dmg > SHA256SUMS.txt`, `gh release create "$GITHUB_REF_NAME" dist/Forty-*.dmg dist/SHA256SUMS.txt --title "Forty $VERSION" --notes-file docs/release-notes/$VERSION.md` with `GH_TOKEN: ${{ github.token }}` and `VERSION=${GITHUB_REF_NAME#v}`.
- `docs/release-notes/0.1.0.md`: short French notes: what Forty can do now (éditeur, terminal, 6 thèmes, polices) + « Installer » steps + the first-launch sentence.

- [ ] **Step 1: Write failing test** `tests/unit/release-config.test.ts` (reads files with `yaml`-free regex/JSON checks): `electron-builder.yml` contains `identity: "-"`, `asarUnpack` with `node-pty`, `artifactName: "Forty-${version}-${arch}.dmg"`; workflow contains `shasum -a 256`, `SHA256SUMS.txt`, `--notes-file docs/release-notes/$VERSION.md`, `tags:` with `'v*'`; `package.json` version is `0.1.0` and has scripts `dist` and `release`; `docs/release-notes/0.1.0.md` exists and contains « Ouvrir quand même ».
- [ ] **Step 2:** run → FAIL. **Step 3:** create the files, install `electron-builder@26` (in background: the network is slow). **Step 4:** run → PASS.
- [ ] **Step 5:** `bash scripts/release.sh 0.1.0` on a dirty tree → exits non-zero with « Le dépôt a des changements non enregistrés. »; on a clean tree with a missing notes file (try `9.9.9`) → non-zero with « Notes de version manquantes : docs/release-notes/9.9.9.md ». (Do not run it for real here: tagging is the user's call.)
- [ ] **Step 6: Commit** `build: electron-builder DMGs and GitHub release workflow`.

---

### Task 6: Build the real DMG and test the packaged app

**Files:**
- Create: `tests/packaged/packaged.spec.ts`, `playwright.packaged.config.ts`
- Modify: `package.json` (script `test:packaged` = `playwright test -c playwright.packaged.config.ts`), `playwright.config.ts` (ignore `tests/packaged`)

**Interfaces:**
- Consumes: `npm run dist` output `dist/mac-arm64/Forty.app` and `dist/Forty-0.1.0-arm64.dmg`.
- `packaged.spec.ts` launches `_electron.launch({ executablePath: 'dist/mac-arm64/Forty.app/Contents/MacOS/Forty', env: { FORTY_HOME, FORTY_USER_DATA, FORTY_UPDATE_FEED: 'http://127.0.0.1:9/none' } })`.

- [ ] **Step 1: Write the failing test:** packaged app window title `Forty`; terminal runs `echo packaged-ok` and shows it (proves node-pty loads from `app.asar.unpacked`); top bar shows the mark (`getByRole('img', { name: 'Forty' })`).
- [ ] **Step 2:** `npm run test:packaged` → FAIL (no build yet).
- [ ] **Step 3:** `npm run dist` (background; slow network). Then:
  - `codesign -dv dist/mac-arm64/Forty.app 2>&1 | grep Signature` → `Signature=adhoc`
  - `hdiutil imageinfo dist/Forty-0.1.0-arm64.dmg | grep -i format` → a read-only compressed format (UDZO/ULFO/ULMO)
  - `ls dist/Forty-0.1.0-x64.dmg` exists
- [ ] **Step 4:** `npm run test:packaged` → PASS. Also `npm test`, `npm run test:e2e`, `npm run typecheck` green.
- [ ] **Step 5:** `hdiutil attach -nobrowse dist/Forty-0.1.0-arm64.dmg`; `ls /Volumes/Forty*` → contains `Forty.app` and the `Applications` link; `hdiutil detach` the volume.
- [ ] **Step 6: Commit** `test: packaged app smoke test`.

The first real release (`bash scripts/release.sh 0.1.0`, `git push --follow-tags`) is **not** part of this plan: it publishes on GitHub and is the user's decision. The final message proposes it.
