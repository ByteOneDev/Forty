import { useEffect, useState } from 'react';
import type { MissionRef, ModuleRef, MoulinetteOutcome, MoulinetteRun, SubmitResult } from '@shared/course';
import { moduleKey } from '@shared/course';
import { cooldownLeftMs, missionState } from '@shared/progress';
import { cleanError, useCourse } from '../state/course-context';

interface Props {
  module: ModuleRef;
  cooldownMin: number;
  onOpenMission(r: MissionRef): void;
}

const MISSION_ICON = { locked: '🔒', open: '○', done: '✓' } as const;
const ENTRY_ICON = { ok: '✓', ko: '✗', skipped: '–' } as const;
const NO_GIT = "Git n'est pas encore installé sur ton Mac. Dans le terminal, tape : xcode-select --install";

const pad = (n: number) => String(n).padStart(2, '0');
function localDate(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function Trace({ run }: { run: MoulinetteRun }) {
  return (
    <div className="trace">
      <section aria-label="Trace" className="trace-col">
        <h4>Trace</h4>
        <pre className="trace-raw">{run.raw}</pre>
      </section>
      <section aria-label="En clair" className="trace-col">
        <h4>En clair</h4>
        <ul className="trace-plain">
          {run.entries.map((e) => (
            <li key={e.mission} className={`entry-${e.status}`}>
              <span aria-hidden="true">{ENTRY_ICON[e.status]}</span> <strong>{e.mission}</strong> {e.simple}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function ModuleView({ module: ref, cooldownMin, onOpenMission }: Props) {
  const { catalog, progress, refresh } = useCourse();
  const [now, setNow] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<SubmitResult | null>(null);
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<MoulinetteOutcome | null>(null);
  const [shown, setShown] = useState<MoulinetteRun | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const course = catalog?.courses.find((c) => c.id === ref.course);
  const mod = course?.modules.find((m) => m.id === ref.module);
  if (!catalog || !mod) return <div className="page" />;

  const runs = progress.modules[moduleKey(ref)]?.runs ?? [];
  const waitMs = cooldownLeftMs(progress, ref, cooldownMin, now);

  const onSubmit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      setSubmitted(await window.forty.course.submit(ref));
    } catch (e) {
      setError(cleanError(e));
    } finally {
      setSubmitting(false);
    }
  };

  const onMoulinette = async () => {
    setRunning(true);
    setError(null);
    try {
      const o = await window.forty.course.moulinette(ref);
      setOutcome(o);
      if (o.status === 'done') setShown(o.run);
      await refresh();
      setNow(Date.now());
    } catch (e) {
      setError(cleanError(e));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="page">
      <h1 className="page-title">{mod.title}</h1>

      <section className="card">
        <h3>Missions</h3>
        <ul className="module-rows">
          {mod.missions.map((m) => {
            const mref = { ...ref, mission: m.id };
            const st = missionState(catalog, progress, mref);
            return (
              <li key={m.id}>
                <button type="button" className="row-btn" disabled={st === 'locked'} onClick={() => onOpenMission(mref)}>
                  <span aria-hidden="true">{MISSION_ICON[st]}</span>
                  <span className="row-title">{m.id} — {m.title}</span>
                  <span className="row-grade">{m.points} pts</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card">
        <h3>Rendu</h3>
        <p className="card-text">
          Quand tu es prêt, rends ton travail. La Moulinette corrige ce que tu as rendu, avec les règles strictes de la piscine.
        </p>
        <div className="actions">
          <button type="button" className="btn" disabled={submitting} onClick={onSubmit}>Rendre</button>
          <button type="button" className="btn btn-primary" disabled={running || waitMs > 0} onClick={onMoulinette}>
            Lancer la Moulinette
          </button>
        </div>
        {waitMs > 0 && <p className="hint-line">Tu pourras relancer la Moulinette dans {Math.ceil(waitMs / 60_000)} min.</p>}
        {error && <p className="error-line" role="alert">{error}</p>}

        {submitted && (
          <div className="submit-steps">
            <ol>
              {submitted.steps.map((s) => (
                <li key={s.command} className={s.ok ? 'step-ok' : 'step-ko'}>
                  <span aria-hidden="true">{s.ok ? '✓' : '✗'}</span> <code>{s.command}</code>
                  <p className="card-text">{s.explain}</p>
                  {s.output && <details><summary>Détail</summary><pre>{s.output}</pre></details>}
                </li>
              ))}
            </ol>
            <p role="status">{submitted.message}</p>
          </div>
        )}

        {outcome?.status === 'nothing' && <p role="status">Tu n'as encore rien rendu.</p>}
        {outcome?.status === 'no-git' && <p role="status">{NO_GIT}</p>}
        {outcome?.status === 'done' && (
          <div className="grade-box">
            <p className="grade">{outcome.run.grade}/100</p>
            <p>{outcome.validated ? 'Module validé 🎉' : 'Il faut 50 pour valider. Tu peux corriger et relancer.'}</p>
          </div>
        )}
        {shown && <Trace run={shown} />}
      </section>

      {runs.length > 0 && (
        <section className="card">
          <h3>Historique</h3>
          <ul className="module-rows">
            {[...runs].reverse().map((r) => (
              <li key={r.at}>
                <button type="button" className="row-btn" aria-pressed={shown?.at === r.at} onClick={() => setShown(r)}>
                  <span className="row-title">{localDate(r.at)} — {r.grade}/100</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
