import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Catalog, Progress } from '@shared/course';
import { EMPTY_PROGRESS } from '@shared/progress';

export interface CourseApi {
  catalog: Catalog | null;
  error: string | null;
  progress: Progress;
  refresh(): Promise<void>;
}

const CourseContext = createContext<CourseApi | null>(null);

/** The message without Electron's « Error invoking remote method … » prefix. */
export function cleanError(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  const i = text.lastIndexOf('Error: ');
  return i >= 0 ? text.slice(i + 'Error: '.length) : text;
}

export function CourseProvider({ children }: { children: ReactNode }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress>(EMPTY_PROGRESS);

  const refresh = useCallback(async () => {
    setProgress(await window.forty.course.progress());
  }, []);

  useEffect(() => {
    window.forty.course.catalog().then(
      (c) => { setCatalog(c); void refresh(); },
      (e) => setError(cleanError(e)),
    );
  }, [refresh]);

  return <CourseContext.Provider value={{ catalog, error, progress, refresh }}>{children}</CourseContext.Provider>;
}

export function useCourse(): CourseApi {
  const api = useContext(CourseContext);
  if (!api) throw new Error('useCourse needs a CourseProvider');
  return api;
}
