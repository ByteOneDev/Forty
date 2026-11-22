import { useState } from 'react';
import type { UpdateInfo } from '@shared/types';

type Phase = { name: 'available' } | { name: 'downloading' } | { name: 'done' } | { name: 'error'; message: string };

export function UpdateBanner({ info, onLater }: { info: UpdateInfo; onLater(): void }) {
  const [phase, setPhase] = useState<Phase>({ name: 'available' });

  const download = async () => {
    setPhase({ name: 'downloading' });
    const r = await window.forty.update.download();
    setPhase(r.ok ? { name: 'done' } : { name: 'error', message: r.message });
  };

  if (phase.name === 'done') {
    return (
      <section className="update-banner" role="status" aria-label="Mise à jour">
        <strong>La nouvelle version est prête à installer.</strong>
        <ol className="update-steps">
          <li>Quitte Forty</li>
          <li>Glisse Forty dans Applications</li>
          <li>Choisis « Remplacer »</li>
        </ol>
        <button type="button" className="btn" onClick={onLater}>Fermer</button>
      </section>
    );
  }

  const busy = phase.name === 'downloading';
  return (
    <section className="update-banner" role="status" aria-label="Mise à jour">
      <div className="update-main">
        <span className="update-dot" aria-hidden="true" />
        <strong>Nouvelle version {info.version} disponible</strong>
        {phase.name === 'error' && <span className="update-error">{phase.message}</span>}
        <span className="update-spacer" />
        <button type="button" className="btn btn-primary" disabled={busy} onClick={download}>
          {busy ? 'Téléchargement…' : phase.name === 'error' ? 'Réessayer' : 'Mettre à jour'}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={onLater}>Plus tard</button>
      </div>
      {info.notes.trim() && (
        <details className="update-notes">
          <summary>Quoi de neuf</summary>
          <p>{info.notes}</p>
        </details>
      )}
    </section>
  );
}
