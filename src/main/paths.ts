import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app } from 'electron';

/** Folder where the student's work lives: FORTY_HOME (tests) or ~/Forty. */
export function workspaceRoot(): string {
  return process.env.FORTY_HOME ?? join(homedir(), 'Forty');
}

/** Course content: FORTY_CONTENT (tests), the app's Resources when packaged, the repo otherwise. */
export function contentRoot(): string {
  if (process.env.FORTY_CONTENT) return process.env.FORTY_CONTENT;
  if (app.isPackaged) return join(process.resourcesPath, 'content');
  // Not packaged: this file is built to <repo>/out/main/index.js, the content is in <repo>/content.
  return fileURLToPath(new URL('../../content', import.meta.url));
}

/** The guard helper shipped with Forty: the app's Resources when packaged, the repo otherwise. */
export function guardResourcesDir(): string {
  if (app.isPackaged) return join(process.resourcesPath, 'guard');
  return fileURLToPath(new URL('../../resources/guard', import.meta.url));
}

/** Folder for app data (settings…): FORTY_USER_DATA (tests) or Electron's userData. */
export function userDataDir(): string {
  return process.env.FORTY_USER_DATA ?? app.getPath('userData');
}
