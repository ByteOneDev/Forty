import { useCallback, useEffect, useState } from 'react';
import type { CheckResult, UpdateInfo } from '@shared/types';
import { UpdateBanner } from './UpdateBanner';
import { TopBar } from './TopBar';
import { MissionPanel } from './MissionPanel';
import { EditorPane } from './EditorPane';
import { TerminalPane } from './TerminalPane';
import { SettingsDialog } from './SettingsDialog';
import { useSettings } from '../state/settings-context';
import { getTheme } from '../theme/themes';
import { codeFontFamily } from '../fonts/fonts';

export function Layout() {
  const { settings } = useSettings();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);

  useEffect(() => window.forty.update.onAvailable(setUpdate), []);
  const onCheckResult = useCallback((r: CheckResult) => {
    if (r.status === 'update') setUpdate(r.info);
  }, []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  return (
    <div className="app" data-testid="app-root">
      <TopBar crumb="Brouillon" onOpenSettings={() => setSettingsOpen(true)} />
      {update && <UpdateBanner key={update.version} info={update} onLater={() => setUpdate(null)} />}
      <main className="workspace">
        <MissionPanel />
        <div className="code-column">
          <EditorPane />
          <section className="panel" aria-label="Terminal">
            <TerminalPane
              theme={getTheme(settings.themeId)}
              fontFamily={codeFontFamily(settings.codeFont)}
              fontSize={settings.fontSize - 1}
            />
          </section>
        </div>
      </main>
      {settingsOpen && <SettingsDialog onClose={closeSettings} onCheckResult={onCheckResult} />}
    </div>
  );
}
