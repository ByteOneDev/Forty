import type { CourseInfo, ModuleRef } from '@shared/course';
import { bestGrade, courseState, moduleState, type State } from '@shared/progress';
import { useCourse } from '../state/course-context';

interface Props {
  onOpenModule(r: ModuleRef): void;
  onOpenScratch(): void;
}

const MODULE_ICON = { locked: '🔒', open: '○', done: '✓' } as const;

function badge(state: State, course: CourseInfo, titles: Map<string, string>): string {
  if (state === 'open') return 'Ouvert';
  if (state === 'done') return 'Fini ✓';
  if (state === 'soon') return 'Bientôt';
  const needs = course.requires.map((r) => titles.get(r) ?? r).join(' et ');
  return `🔒 Finis ${needs} pour l'ouvrir`;
}

export function CourseMap({ onOpenModule, onOpenScratch }: Props) {
  const { catalog, error, progress } = useCourse();

  const scratch = (
    <button type="button" className="card scratch-card" onClick={onOpenScratch}>
      <strong>Brouillon</strong>
      <span className="card-text">Un espace libre pour essayer.</span>
    </button>
  );

  // Broken course files must not hide the Brouillon.
  if (error) {
    return (
      <div className="page">
        <div className="card card-error">
          <p>Les cours n'ont pas pu être chargés.</p>
          <details><summary>Détail</summary><pre>{error}</pre></details>
        </div>
        <div className="card-grid">{scratch}</div>
      </div>
    );
  }
  if (!catalog) return <div className="page" />;

  const titles = new Map(catalog.courses.map((c) => [c.id, c.title]));
  return (
    <div className="page">
      <h1 className="page-title">Tes cours</h1>
      <div className="card-grid">
        {catalog.courses.map((course) => {
          const state = courseState(catalog, progress, course.id);
          const titleId = `course-${course.id}`;
          return (
            <section key={course.id} className={`card course-card is-${state}`} aria-labelledby={titleId}>
              <header className="card-head">
                <h2 id={titleId}>{course.title}</h2>
                <span className={`badge badge-${state}`}>{badge(state, course, titles)}</span>
              </header>
              <p className="card-text">{course.summary}</p>
              {(state === 'open' || state === 'done') && (
                <ul className="module-rows">
                  {course.modules.map((m) => {
                    const ref = { course: course.id, module: m.id };
                    const ms = moduleState(catalog, progress, ref);
                    const best = bestGrade(progress, ref);
                    return (
                      <li key={m.id}>
                        <button type="button" className="row-btn" disabled={ms === 'locked'} onClick={() => onOpenModule(ref)}>
                          <span aria-hidden="true">{MODULE_ICON[ms]}</span>
                          <span className="row-title">{m.title}</span>
                          {best !== null && <span className="row-grade">{best}/100</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
        {scratch}
      </div>
    </div>
  );
}
