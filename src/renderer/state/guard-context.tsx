import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { GuardOutcome, GuardStatus } from '@shared/guard';
import { cleanError } from './course-context';

export interface GuardApi {
  /** null while loading or when the guard is unavailable */
  status: GuardStatus | null;
  /** why the guard is unavailable */
  error: string | null;
  busy: boolean;
  /** the last action's message */
  message: string | null;
  enable(): Promise<void>;
  disable(): Promise<void>;
  examStart(seconds: number): Promise<void>;
  examStop(): Promise<void>;
  refresh(): Promise<void>;
}

const GuardContext = createContext<GuardApi | null>(null);
const EXAM_POLL_MS = 5_000;

export function GuardProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<GuardStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await window.forty.guard.status());
      setError(null);
    } catch (e) {
      setError(cleanError(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  // While internet is cut, look again often: the watchdog gives it back on its own.
  const examOn = !!status?.examUntil;
  useEffect(() => {
    if (!examOn) return;
    const t = setInterval(() => void refresh(), EXAM_POLL_MS);
    return () => clearInterval(t);
  }, [examOn, refresh]);

  const run = useCallback(async (action: () => Promise<GuardOutcome>) => {
    setBusy(true);
    try {
      const r = await action();
      setMessage(r.message);
      setStatus(r.status);
    } catch (e) {
      setMessage(`Ça n'a pas marché : ${cleanError(e)}`);
    } finally {
      setBusy(false);
    }
  }, []);

  const api = useMemo<GuardApi>(() => ({
    status, error, busy, message, refresh,
    enable: () => run(() => window.forty.guard.enable()),
    disable: () => run(() => window.forty.guard.disable()),
    examStart: (seconds) => run(() => window.forty.guard.examStart(seconds)),
    examStop: () => run(() => window.forty.guard.examStop()),
  }), [status, error, busy, message, refresh, run]);

  return <GuardContext.Provider value={api}>{children}</GuardContext.Provider>;
}

export function useGuard(): GuardApi {
  const g = useContext(GuardContext);
  if (!g) throw new Error('useGuard needs a GuardProvider');
  return g;
}
