import type { CheckResult, DownloadOutcome, UpdateInfo } from '@shared/types';
import { CorruptDownloadError } from './downloader';

const FIRST_CHECK_MS = 10_000;
const EVERY_MS = 86_400_000;


interface Deps {
  check: () => Promise<CheckResult>;
  download: (info: UpdateInfo) => Promise<string>;
  /** like shell.openPath: resolves '' on success, an error message otherwise */
  open: (path: string) => Promise<string>;
  reveal: (path: string) => void;
  notify: (info: UpdateInfo) => void;
  autoEnabled: () => Promise<boolean>;
}

export class UpdateService {
  private latest: UpdateInfo | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor(private deps: Deps) {}

  start(): void {
    const auto = async () => {
      if (await this.deps.autoEnabled()) await this.checkNow();
    };
    this.timers.push(setTimeout(() => {
      void auto();
      this.timers.push(setInterval(() => void auto(), EVERY_MS));
    }, FIRST_CHECK_MS));
  }

  stop(): void {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
  }

  async checkNow(): Promise<CheckResult> {
    const result = await this.deps.check();
    if (result.status === 'update' && result.info.version !== this.latest?.version) {
      this.latest = result.info;
      this.deps.notify(result.info);
    }
    return result;
  }

  async downloadLatest(): Promise<DownloadOutcome> {
    if (!this.latest) return { ok: false, message: 'Aucune mise à jour à télécharger.' };
    try {
      const path = await this.deps.download(this.latest);
      if (await this.deps.open(path)) {
        this.deps.reveal(path);
        return { ok: false, message: "Le fichier est dans Téléchargements, mais il n'a pas pu s'ouvrir. Ouvre-le toi-même." };
      }
      return { ok: true, path };
    } catch (e) {
      if (e instanceof CorruptDownloadError) return { ok: false, message: e.message };
      return { ok: false, message: 'Le téléchargement a échoué. Réessaie plus tard.' };
    }
  }
}
