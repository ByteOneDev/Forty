import { FortyMark } from './FortyMark';
import { GuardBadge } from './GuardBadge';

export interface Crumb {
  label: string;
  onClick?(): void;
}

interface Props {
  crumbs: Crumb[];
  onOpenSettings(): void;
  /** the AI badge opens the settings at the « Sites d'IA » section */
  onOpenGuard(): void;
}

function GearIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

export function TopBar({ crumbs, onOpenSettings, onOpenGuard }: Props) {
  return (
    <header className="topbar">
      <div className="topbar-logo">
        <FortyMark size={22} />
        Forty
      </div>
      <nav className="topbar-crumbs" aria-label="Où je suis">
        {crumbs.map((c, i) => (
          <span key={i} className="crumb">
            {i > 0 && <span className="crumb-sep" aria-hidden="true">›</span>}
            {c.onClick
              ? <button type="button" className="crumb-btn" onClick={c.onClick}>{c.label}</button>
              : <span className="topbar-crumb" aria-current="page">{c.label}</span>}
          </span>
        ))}
      </nav>
      <div className="topbar-spacer" />
      <GuardBadge onOpenSettings={onOpenGuard} />
      <button type="button" className="btn btn-icon" aria-label="Réglages" title="Réglages" onClick={onOpenSettings}>
        <GearIcon />
      </button>
    </header>
  );
}
