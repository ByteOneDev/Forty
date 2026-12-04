import { useState } from 'react';
import { useGuard } from '../state/guard-context';

const PASSWORD_HINT = "macOS va te demander ton mot de passe. C'est la fenêtre officielle du Mac.";
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** Réglages: the AI block and the exam internet cut. */
export function GuardSection() {
  const { status, error, busy, message, enable, disable, examStart, examStop } = useGuard();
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
      <section className="settings-section">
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
      <section className="settings-section guard-section">
        <h3>Sites d'IA</h3>
        <p>{sentence}</p>
        {needsUpdate || status.aiBlock === 'off' ? (
          <>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={click('ai', enable)}>
              {needsUpdate ? 'Mettre à jour le blocage' : "Bloquer les sites d'IA"}
            </button>
            <p className="settings-hint">{PASSWORD_HINT}</p>
          </>
        ) : (
          <div className="update-row">
            <button type="button" className="btn" disabled={busy || !!exam} onClick={click('ai', disable)}>
              Enlever le blocage
            </button>
            <span className="settings-hint">
              {exam ? 'Pas pendant un examen.' : "Le Mac va vérifier que c'est toi : Touch ID ou ton mot de passe."}
            </span>
          </div>
        )}
        {result('ai')}
        <details className="guard-list">
          <summary>Voir les sites bloqués</summary>
          <ul>{status.services.map((s) => <li key={s}>{s}</li>)}</ul>
        </details>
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
