import { useEffect, useRef, useState } from 'react';
import type { CheckReport, MissionInfo, MissionRef } from '@shared/course';
import { missionKey } from '@shared/course';
import { Markup } from './Markup';
import { cleanError, useCourse } from '../state/course-context';
import { flushEditors } from '../state/editor-flush';

export interface OpenMission {
  ref: MissionRef;
  info: MissionInfo;
  glossary: Record<string, string>;
  /** relative to ~/Forty */
  dir: string;
  next: MissionRef | null;
}

interface Props {
  mission?: OpenMission;
  onOpen?(r: MissionRef): void;
}

export function MissionPanel({ mission, onOpen }: Props) {
  if (!mission) {
    return (
      <section className="panel" aria-label="Mission">
        <div className="panel-header">📖 Mission</div>
        <div className="panel-body">
          <div className="mission-placeholder">Ta mission s'affichera ici.</div>
        </div>
      </section>
    );
  }
  return <Mission key={missionKey(mission.ref)} mission={mission} onOpen={onOpen} />;
}

function Mission({ mission, onOpen }: { mission: OpenMission; onOpen?(r: MissionRef): void }) {
  const { ref, info, glossary, dir, next } = mission;
  const { progress, refresh } = useCourse();
  const saved = progress.missions[missionKey(ref)];
  const [line, setLine] = useState<number | null>(null);
  const [steps, setSteps] = useState<number[]>(saved?.steps ?? []);
  const [hints, setHints] = useState(saved?.hintsShown ?? 0);
  const [checking, setChecking] = useState(false);
  const [report, setReport] = useState<CheckReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reportBox = useRef<HTMLDivElement>(null);

  // The result appears under the buttons: bring it into view.
  useEffect(() => { if (report) reportBox.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }); }, [report]);

  // Progress arrives after the first render: catch up once it is known.
  useEffect(() => { if (saved) setHints((h) => Math.max(h, saved.hintsShown)); }, [saved?.hintsShown]);
  useEffect(() => { if (saved) setSteps(saved.steps); }, [saved?.steps.join(',')]);

  const [hinting, setHinting] = useState(false);

  // Each change is saved, then the shared progress is reloaded, so coming back shows it.
  const toggleStep = (i: number) => {
    const nextSteps = steps.includes(i) ? steps.filter((s) => s !== i) : [...steps, i].sort();
    setSteps(nextSteps);
    void window.forty.course.setSteps(ref, nextSteps).then(refresh);
  };

  // Disabled while waiting: a double-click must not show two hints at once.
  const revealHint = async () => {
    if (hinting) return;
    setHinting(true);
    try {
      setHints(await window.forty.course.revealHint(ref));
      await refresh();
    } finally {
      setHinting(false);
    }
  };

  const verify = async () => {
    setChecking(true);
    setError(null);
    try {
      await flushEditors();
      const r = await window.forty.course.verify(ref);
      setReport(r);
      if (r.ok) await refresh();
    } catch (e) {
      setError(cleanError(e));
    } finally {
      setChecking(false);
    }
  };

  return (
    <section className="panel mission" aria-label="Mission">
      <div className="panel-header">📖 Mission</div>
      <div className="panel-body mission-body">
        <h2 className="mission-title">{info.title}</h2>

        <h3>L'idée</h3>
        <p className="mission-idea"><Markup text={info.idea} glossary={glossary} /></p>

        <h3>Exemple</h3>
        <ol className="example">
          {info.example.lines.map((l, i) => (
            <li key={i}>
              <button type="button" className="example-line" aria-expanded={line === i} onClick={() => setLine(line === i ? null : i)}>
                {l.code}
              </button>
              {line === i && <div role="note" className="bubble"><Markup text={l.explain} glossary={glossary} /></div>}
            </li>
          ))}
        </ol>

        <h3>À toi !</h3>
        <ul className="steps">
          {info.steps.map((s, i) => (
            <li key={i}>
              <label>
                <input type="checkbox" checked={steps.includes(i)} onChange={() => toggleStep(i)} />
                <span><Markup text={s} glossary={glossary} /></span>
              </label>
            </li>
          ))}
        </ul>
        <p className="rendu">
          Fichier à rendre : {info.rendu.map((r) => <code key={r}>{r}</code>)}
        </p>
        <p className="rendu-dir">Dossier : <code>~/Forty/{dir}</code></p>
        {info.given && Object.keys(info.given).length > 0 && (
          <p className="rendu-dir">Fichiers fournis : <code>~/Forty/{ref.course}/{ref.module}/fournis/{ref.mission}</code></p>
        )}

        {hints > 0 && (
          <ol className="hints">
            {info.hints.slice(0, hints).map((h, i) => (
              <li key={i}><strong>Indice {i + 1}</strong> <Markup text={h} glossary={glossary} /></li>
            ))}
          </ol>
        )}

        <div className="actions">
          <button type="button" className="btn" disabled={hints >= 3 || hinting} onClick={revealHint}>
            {hints >= 3 ? "Plus d'indice" : '💡 Je bloque'}
          </button>
          <button type="button" className="btn btn-primary" disabled={checking} onClick={verify}>
            {checking ? 'Vérification…' : '✓ Vérifier'}
          </button>
        </div>
        {error && <p className="error-line" role="alert">{error}</p>}

        {report && (
          <div ref={reportBox} className="report" role="status">
            <ul className="report-items">
              {report.items.map((it, i) => (
                <li key={i} className={it.ok ? 'item-ok' : 'item-ko'}>
                  <span aria-hidden="true">{it.ok ? '✅' : '❌'}</span> <span>{it.name}</span>
                  {!it.ok && it.message && <p className="item-msg"><Markup text={it.message} glossary={glossary} /></p>}
                  {!it.ok && it.hint && <p className="item-hint"><em>{it.hint}</em></p>}
                  {!it.ok && it.detail && <details><summary>Détail</summary><pre>{it.detail}</pre></details>}
                </li>
              ))}
            </ul>
            {report.ok && (
              <div className="success">
                <p>Bravo ! Mission réussie.</p>
                {next && onOpen && <button type="button" className="btn btn-primary" onClick={() => onOpen(next)}>Mission suivante →</button>}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
