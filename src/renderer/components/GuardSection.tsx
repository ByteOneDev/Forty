import { useEffect, useRef, useState } from 'react';
import { useGuard } from '../state/guard-context';

const PASSWORD_HINT = "macOS va te demander ton mot de passe. C'est la fenêtre officielle du Mac.";
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** Réglages: the AI block and the exam internet cut. autoScroll: opened from the top-bar badge. */
export function GuardSection({ autoScroll = false }: { autoScroll?: boolean }) {
  const { status, error, busy, message, enable, disable, examStart, examStop } = useGuard();
  const sectionRef = useRef<HTMLElement>(null);
  const loaded = status !== null;
  useEffect(() => {
    if (autoScroll && loaded) sectionRef.current?.scrollIntoView?.({ block: 'start' });
  }, [autoScroll, loaded]);
  // Removing the block takes two steps, and never sits where « Bloquer » was.
  const [confirming, setConfirming] = useState(false);
  // The result shows in the section where the button was clicked.
  const [area, setArea] = useState<'ai' | 'net'>('ai');
  const click = (where: 'ai' | 'net', action: () => Promise<void>) => () => {
    setArea(where);
    void action();
  };
  const result = (where: 'ai' | 'net') =>
    message && area === where ? <p className="guard-message" role="status">{message}</p> : null;

  if (!status) {
    return (
      <section className="settings-section" ref={sectionRef}>
        <h3>Sites d'IA</h3>
        <p className="settings-hint">{error ?? 'Chargement…'}</p>
      </section>
    );
  }

  const exam = status.examUntil;
  const needsUpdate = status.aiBlock === 'partial' || (status.aiBlock === 'on' && status.helper === 'outdated');
  const sentence = needsUpdate ? 'La liste des sites a changé. Mets le blocage à jour.'
    : status.aiBlock === 'on' ? 'Le blocage est actif ✓'
      : "Le blocage est éteint. Les sites d'IA sont ouverts.";

  return (
    <>
      <section className="settings-section guard-section" ref={sectionRef}>
        <h3>Sites d'IA</h3>
        <p>{sentence}</p>
        {(needsUpdate || status.aiBlock === 'off') && (
          <>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={click('ai', enable)}>
              {needsUpdate ? 'Mettre à jour le blocage' : "Bloquer les sites d'IA"}
            </button>
            <p className="settings-hint">{PASSWORD_HINT}</p>
          </>
        )}
        {result('ai')}
        <details className="guard-list">
          <summary>Voir les sites bloqués</summary>
          <ul>{status.services.map((s) => <li key={s}>{s}</li>)}</ul>
        </details>
        {!needsUpdate && status.aiBlock === 'on' && (confirming ? (
          <div className="guard-confirm">
            <p>Les sites d'IA seront ouverts. Tu es sûr ?</p>
            <div className="update-row">
              <button type="button" className="btn btn-primary" onClick={() => setConfirming(false)}>
                Non, garder le blocage
              </button>
              <button
                type="button" className="btn" disabled={busy || !!exam}
                onClick={() => { setConfirming(false); click('ai', disable)(); }}
              >
                Oui, enlever le blocage
              </button>
            </div>
            <p className="settings-hint">Le Mac va vérifier que c'est toi : Touch ID ou ton mot de passe.</p>
          </div>
        ) : (
          <div className="update-row guard-remove">
            <button type="button" className="btn" disabled={busy || !!exam} onClick={() => setConfirming(true)}>
              Enlever le blocage
            </button>
            {exam && <span className="settings-hint">Pas pendant un examen.</span>}
          </div>
        ))}
      </section>

      <section className="settings-section guard-section">
        <h3>Internet pendant les examens</h3>
        <p>Pendant un examen, Forty coupe internet. Il revient toujours à la fin, même si Forty plante.</p>
        {exam && <p><strong>Internet est coupé jusqu'à {hhmm(exam)}.</strong></p>}
        <div className="update-row">
          {!exam && (
            <button type="button" className="btn" disabled={busy} onClick={click('net', () => examStart(60))}>
              Essayer : couper internet 1 minute
            </button>
          )}
          <button type="button" className="btn" disabled={busy} onClick={click('net', examStop)}>
            Rétablir internet
          </button>
        </div>
        {result('net')}
      </section>
    </>
  );
}
