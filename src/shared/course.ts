// Course content, checks, progress and Moulinette types shared by main and renderer.

export interface ModuleRef { course: string; module: string }
export interface MissionRef extends ModuleRef { mission: string }
export const moduleKey = (r: ModuleRef) => `${r.course}/${r.module}`;
export const missionKey = (r: MissionRef) => `${r.course}/${r.module}/${r.mission}`;

export type CodeLanguage = 'shell' | 'c' | 'python' | 'plaintext';

export interface ExampleLine {
  code: string;
  /** markup */
  explain: string;
}

export interface MissionInfo {
  id: string;
  title: string;
  points: number;
  /** markup, one sentence */
  idea: string;
  example: { language: CodeLanguage; lines: ExampleLine[] };
  /** 3–5, markup */
  steps: string[];
  /** exactly 3, markup */
  hints: [string, string, string];
  /** exact entry names expected in the mission folder */
  rendu: string[];
  /** one of rendu, or null → the editor shows brouillon.sh */
  editorFile: string | null;
  /** file name → content, written to ~/Forty/<course>/<module>/fournis/<mission>/ */
  given?: Record<string, string>;
  /** the checks call `git`: without Git, « Vérifier » says how to install it instead of running them */
  needsGit?: boolean;
}
export interface ModuleInfo { id: string; title: string; missions: MissionInfo[] }
export interface CourseInfo {
  id: string;
  title: string;
  summary: string;
  requires: string[];
  glossary: Record<string, string>;
  modules: ModuleInfo[];
}
export interface Catalog { courses: CourseInfo[] }

export interface FileExpect {
  path: string;
  /** default true */
  exists?: boolean;
  type?: 'file' | 'dir' | 'symlink';
  content?: string;
  /** octal permission bits, e.g. "755" */
  mode?: string;
  size?: number;
  /** "YYYY-MM-DDTHH:MM", local time, minute precision */
  mtime?: string;
  linkTarget?: string;
}

export type SetupFile = string | { content?: string; mode?: string; mtime?: string; dir?: true; link?: string };

/** Options shared by the 'script' and 'command' tests. */
export interface RunOptions {
  args?: string[];
  stdin?: string;
  env?: Record<string, string>;
  /** relative paths in the work dir */
  setup?: Record<string, SetupFile>;
  /** bash, runs in the work dir after setup, before the student's code */
  setupScript?: string;
  /** name → bash script body, put first in PATH */
  fakeCommands?: Record<string, string>;
  /** exactly one of stdout / reference, or neither */
  stdout?: string;
  reference?: string;
  /** default 'exact' */
  compare?: 'exact' | 'sorted-lines';
  exitCode?: number;
  files?: FileExpect[];
  timeoutMs?: number;
  hint?: string;
}

export type MissionTest =
  | { kind: 'file'; name: string; expect: FileExpect; hint?: string }
  | ({ kind: 'script'; name: string; script: string } & RunOptions)
  | ({ kind: 'command'; name: string; run: string; uses: string[] } & RunOptions)
  | { kind: 'tar'; name: string; archive: string; entries: FileExpect[]; only?: boolean; hint?: string };

export interface MissionFull extends MissionInfo { tests: MissionTest[] }
export interface ModuleFull extends Omit<ModuleInfo, 'missions'> { missions: MissionFull[] }
export interface CourseFull extends Omit<CourseInfo, 'modules'> { modules: ModuleFull[] }
export interface CatalogFull { courses: CourseFull[] }

export interface CheckItem { name: string; ok: boolean; message?: string; hint?: string; detail?: string }
export interface CheckReport { ok: boolean; items: CheckItem[] }

export interface TraceEntry { mission: string; status: 'ok' | 'ko' | 'skipped'; points: number; simple: string }
export interface MoulinetteRun {
  /** ISO date */
  at: string;
  grade: number;
  commit: string;
  entries: TraceEntry[];
  raw: string;
}
export interface MissionProgress { done: boolean; hintsShown: number; steps: number[] }
export interface ModuleProgress { runs: MoulinetteRun[]; validated: boolean }
export interface Progress {
  version: 1;
  missions: Record<string, MissionProgress>;
  modules: Record<string, ModuleProgress>;
}

export interface SubmitStep { command: string; explain: string; ok: boolean; output: string }
export interface SubmitResult { ok: boolean; message: string; steps: SubmitStep[] }
export type MoulinetteOutcome =
  | { status: 'cooldown'; waitMin: number }
  | { status: 'nothing' }
  | { status: 'no-git' }
  | { status: 'done'; run: MoulinetteRun; validated: boolean };
