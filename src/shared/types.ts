export type ThemeId = 'minuit' | 'graphite' | 'foret' | 'sable' | 'nuage' | 'lavande';
export type UiFontId = 'inter' | 'lexend' | 'atkinson' | 'opendyslexic';
export type CodeFontId = 'jetbrains-mono' | 'fira-code' | 'atkinson-mono';

export const THEME_IDS: readonly ThemeId[] = ['minuit', 'graphite', 'foret', 'sable', 'nuage', 'lavande'];
export const UI_FONT_IDS: readonly UiFontId[] = ['inter', 'lexend', 'atkinson', 'opendyslexic'];
export const CODE_FONT_IDS: readonly CodeFontId[] = ['jetbrains-mono', 'fira-code', 'atkinson-mono'];

export interface Settings {
  version: 1;
  themeId: ThemeId;
  uiFont: UiFontId;
  codeFont: CodeFontId;
  /** px, 12–24 */
  fontSize: number;
  /** em, 0–0.2 */
  letterSpacing: number;
  /** 1.2–2.2 */
  lineHeight: number;
  /** check GitHub for a new version at launch and every 24 h */
  autoUpdateCheck: boolean;
  /** minutes to wait between two Moulinette runs on a module, 0–60 */
  moulinetteCooldownMin: number;
}

import type { GuardOutcome, GuardStatus } from './guard';
import type {
  Catalog, CheckReport, MissionRef, ModuleRef, MoulinetteOutcome, Progress, SubmitResult,
} from './course';

export type CheckResult = { status: 'update'; info: UpdateInfo } | { status: 'up-to-date' } | { status: 'error' };
export type DownloadOutcome = { ok: true; path: string } | { ok: false; message: string };

export interface FortyApi {
  app: { version(): Promise<string> };
  update: {
    check(): Promise<CheckResult>;
    download(): Promise<DownloadOutcome>;
    onAvailable(cb: (info: UpdateInfo) => void): () => void;
  };
  settings: { load(): Promise<Settings>; save(s: Settings): Promise<void> };
  fs: {
    readText(rel: string): Promise<string | null>;
    writeText(rel: string, content: string): Promise<void>;
  };
  course: {
    /** rejects with the content error message if the course files are broken */
    catalog(): Promise<Catalog>;
    progress(): Promise<Progress>;
    /** dir is relative to ~/Forty, e.g. "shell/shell00/ex00" */
    open(r: MissionRef): Promise<{ dir: string }>;
    setSteps(r: MissionRef, steps: number[]): Promise<void>;
    /** new hintsShown, max 3 */
    revealHint(r: MissionRef): Promise<number>;
    verify(r: MissionRef): Promise<CheckReport>;
    submit(r: ModuleRef): Promise<SubmitResult>;
    moulinette(r: ModuleRef): Promise<MoulinetteOutcome>;
  };
  guard: {
    /** rejects with the error message if the guard is unavailable (broken blocklist) */
    status(): Promise<GuardStatus>;
    enable(): Promise<GuardOutcome>;
    disable(): Promise<GuardOutcome>;
    /** cut internet for 10–28800 seconds */
    examStart(seconds: number): Promise<GuardOutcome>;
    examStop(): Promise<GuardOutcome>;
  };
  pty: {
    /** cwd: folder relative to ~/Forty (default: ~/Forty) */
    spawn(cwd?: string): Promise<string>;
    write(id: string, data: string): void;
    resize(id: string, cols: number, rows: number): void;
    kill(id: string): void;
    onData(id: string, cb: (data: string) => void): () => void;
    onExit(id: string, cb: (code: number) => void): () => void;
  };
}

export const IPC = {
  settingsLoad: 'settings:load',
  settingsSave: 'settings:save',
  fsReadText: 'fs:readText',
  fsWriteText: 'fs:writeText',
  ptySpawn: 'pty:spawn',
  ptyWrite: 'pty:write',
  ptyResize: 'pty:resize',
  ptyKill: 'pty:kill',
  ptyData: (id: string) => `pty:data:${id}`,
  ptyExit: (id: string) => `pty:exit:${id}`,
  appVersion: 'app:version',
  updateCheck: 'update:check',
  updateDownload: 'update:download',
  updateAvailable: 'update:available',
  courseCatalog: 'course:catalog',
  courseProgress: 'course:progress',
  courseOpen: 'course:open',
  courseSteps: 'course:steps',
  courseHint: 'course:hint',
  courseVerify: 'course:verify',
  courseSubmit: 'course:submit',
  courseMoulinette: 'course:moulinette',
  guardStatus: 'guard:status',
  guardEnable: 'guard:enable',
  guardDisable: 'guard:disable',
  guardExamStart: 'guard:examStart',
  guardExamStop: 'guard:examStop',
} as const;

export type Arch = 'arm64' | 'x64';

export interface UpdateInfo {
  /** without "v" */
  version: string;
  /** release body, plain text */
  notes: string;
  dmgName: string;
  dmgUrl: string;
  /** lower-case hex */
  sha256: string;
  /** html_url of the release */
  pageUrl: string;
}
