import { useCallback, useEffect, useState } from 'react';
import type { CheckResult, UpdateInfo } from '@shared/types';
import type { MissionRef, ModuleRef } from '@shared/course';
import { UpdateBanner } from './UpdateBanner';
import { TopBar, type Crumb } from './TopBar';
import { MissionPanel, type OpenMission } from './MissionPanel';
import { EditorPane } from './EditorPane';
import { TerminalPane } from './TerminalPane';
import { SettingsDialog } from './SettingsDialog';
import { CourseMap } from './CourseMap';
import { ModuleView } from './ModuleView';
import { useSettings } from '../state/settings-context';
import { cleanError, useCourse } from '../state/course-context';
import { getTheme } from '../theme/themes';
import { codeFontFamily } from '../fonts/fonts';

export type View =
  | { kind: 'map' }
  | { kind: 'module'; ref: ModuleRef }
  | { kind: 'mission'; ref: MissionRef }
  | { kind: 'scratch' };

export function Layout() {
  const { settings } = useSettings();
  const { catalog } = useCourse();
  const [settingsOpen, setSettingsOpen] = useState<false | 'all' | 'guard'>(false);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [view, setView] = useState<View>({ kind: 'map' });
  const [opened, setOpened] = useState<OpenMission | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);

  // A mission opens in two steps: main creates its folder (and the module repo), then the screen shows.
  const missionRef = view.kind === 'mission' ? view.ref : null;
  const missionId = missionRef ? `${missionRef.course}/${missionRef.module}/${missionRef.mission}` : '';
  useEffect(() => {
    setOpened(null);
    setOpenError(null);
    if (!missionRef || !catalog) return;
    const course = catalog.courses.find((c) => c.id === missionRef.course);
    const mod = course?.modules.find((m) => m.id === missionRef.module);
    const index = mod?.missions.findIndex((m) => m.id === missionRef.mission) ?? -1;
    if (!course || !mod || index < 0) return;
    let alive = true;
    window.forty.course.open(missionRef).then(
      ({ dir }) => {
        if (!alive) return;
        const nextInfo = mod.missions[index + 1];
        setOpened({
          ref: missionRef, info: mod.missions[index], glossary: course.glossary, dir,
          next: nextInfo ? { ...missionRef, mission: nextInfo.id } : null,
        });
      },
      (e) => { if (alive) setOpenError(cleanError(e)); },
    );
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missionId, catalog]);

  useEffect(() => window.forty.update.onAvailable(setUpdate), []);
  const onCheckResult = useCallback((r: CheckResult) => {
    if (r.status === 'update') setUpdate(r.info);
  }, []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  const crumbs = (): Crumb[] => {
    const home: Crumb = { label: 'Cours', onClick: () => setView({ kind: 'map' }) };
    if (view.kind === 'map') return [{ label: 'Cours' }];
    if (view.kind === 'scratch') return [home, { label: 'Brouillon' }];
    const course = catalog?.courses.find((c) => c.id === view.ref.course);
    const mod = course?.modules.find((m) => m.id === view.ref.module);
    const courseCrumb: Crumb = { label: course?.title ?? view.ref.course };
    if (view.kind === 'module') return [home, courseCrumb, { label: mod?.title ?? view.ref.module }];
    const mission = mod?.missions.find((m) => m.id === view.ref.mission);
    const ref = { course: view.ref.course, module: view.ref.module };
    return [
      home, courseCrumb,
      { label: mod?.title ?? view.ref.module, onClick: () => setView({ kind: 'module', ref }) },
      { label: mission?.title ?? view.ref.mission },
    ];
  };

  const codeArea = (file: string, cwd?: string) => (
    <div className="code-column">
      <EditorPane key={file} file={file} />
      <section className="panel" aria-label="Terminal">
        <TerminalPane
          key={cwd ?? '~'}
          cwd={cwd}
          theme={getTheme(settings.themeId)}
          fontFamily={codeFontFamily(settings.codeFont)}
          fontSize={settings.fontSize - 1}
        />
      </section>
    </div>
  );

  return (
    <div className="app" data-testid="app-root">
      <TopBar crumbs={crumbs()} onOpenSettings={() => setSettingsOpen('all')} onOpenGuard={() => setSettingsOpen('guard')} />
      {update && <UpdateBanner key={update.version} info={update} onLater={() => setUpdate(null)} />}
      {view.kind === 'map' && (
        <CourseMap onOpenModule={(ref) => setView({ kind: 'module', ref })} onOpenScratch={() => setView({ kind: 'scratch' })} />
      )}
      {view.kind === 'module' && (
        <ModuleView
          key={`${view.ref.course}/${view.ref.module}`}
          module={view.ref}
          cooldownMin={settings.moulinetteCooldownMin}
          onOpenMission={(ref) => setView({ kind: 'mission', ref })}
        />
      )}
      {view.kind === 'scratch' && (
        <main className="workspace">
          <MissionPanel />
          {codeArea('brouillon.sh')}
        </main>
      )}
      {view.kind === 'mission' && openError && (
        <div className="page"><div className="card card-error"><p>{openError}</p></div></div>
      )}
      {view.kind === 'mission' && opened && (
        <main className="workspace">
          <MissionPanel mission={opened} onOpen={(ref) => setView({ kind: 'mission', ref })} />
          {codeArea(opened.info.editorFile ? `${opened.dir}/${opened.info.editorFile}` : 'brouillon.sh', opened.dir)}
        </main>
      )}
      {settingsOpen && <SettingsDialog onClose={closeSettings} onCheckResult={onCheckResult} focusGuard={settingsOpen === 'guard'} />}
    </div>
  );
}
