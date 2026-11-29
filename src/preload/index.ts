import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type FortyApi } from '@shared/types';

function listen<T>(channel: string, cb: (value: T) => void): () => void {
  const listener = (_e: unknown, value: T) => cb(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: FortyApi = {
  app: { version: () => ipcRenderer.invoke(IPC.appVersion) },
  update: {
    check: () => ipcRenderer.invoke(IPC.updateCheck),
    download: () => ipcRenderer.invoke(IPC.updateDownload),
    onAvailable: (cb) => listen(IPC.updateAvailable, cb),
  },
  settings: {
    load: () => ipcRenderer.invoke(IPC.settingsLoad),
    save: (s) => ipcRenderer.invoke(IPC.settingsSave, s),
  },
  fs: {
    readText: (rel) => ipcRenderer.invoke(IPC.fsReadText, rel),
    writeText: (rel, content) => ipcRenderer.invoke(IPC.fsWriteText, rel, content),
  },
  course: {
    catalog: () => ipcRenderer.invoke(IPC.courseCatalog),
    progress: () => ipcRenderer.invoke(IPC.courseProgress),
    open: (r) => ipcRenderer.invoke(IPC.courseOpen, r),
    setSteps: (r, steps) => ipcRenderer.invoke(IPC.courseSteps, r, steps),
    revealHint: (r) => ipcRenderer.invoke(IPC.courseHint, r),
    verify: (r) => ipcRenderer.invoke(IPC.courseVerify, r),
    submit: (r) => ipcRenderer.invoke(IPC.courseSubmit, r),
    moulinette: (r) => ipcRenderer.invoke(IPC.courseMoulinette, r),
  },
  guard: {
    status: () => ipcRenderer.invoke(IPC.guardStatus),
    enable: () => ipcRenderer.invoke(IPC.guardEnable),
    disable: () => ipcRenderer.invoke(IPC.guardDisable),
    examStart: (seconds) => ipcRenderer.invoke(IPC.guardExamStart, seconds),
    examStop: () => ipcRenderer.invoke(IPC.guardExamStop),
  },
  pty: {
    spawn: (cwd) => ipcRenderer.invoke(IPC.ptySpawn, cwd),
    write: (id, d) => ipcRenderer.send(IPC.ptyWrite, id, d),
    resize: (id, c, r) => ipcRenderer.send(IPC.ptyResize, id, c, r),
    kill: (id) => ipcRenderer.send(IPC.ptyKill, id),
    onData: (id, cb) => listen(IPC.ptyData(id), cb),
    onExit: (id, cb) => listen(IPC.ptyExit(id), cb),
  },
};

contextBridge.exposeInMainWorld('forty', api);
