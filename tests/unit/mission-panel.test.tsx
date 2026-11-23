// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CheckReport } from '@shared/course';
import { CourseProvider } from '../../src/renderer/state/course-context';
import { MissionPanel } from '../../src/renderer/components/MissionPanel';
import { registerFlush } from '../../src/renderer/state/editor-flush';
import { emptyProgress, fixtureCatalog, stubCourse } from './fixtures/course-ui';

afterEach(cleanup);

const EX00 = { course: 'demo', module: 'demo00', mission: 'ex00' };
const EX01 = { ...EX00, mission: 'ex01' };

const info = <T extends object>(m: T, given?: Record<string, string> | null) => {
  const { given: _g, ...rest } = m as T & { given?: unknown };
  return given === null ? rest : { ...rest, given: given ?? { 'a.txt': 'A\n' } };
};

async function renderPanel(opts: { report?: CheckReport; hintsShown?: number; given?: Record<string, string> | null } = {}) {
  const catalog = await fixtureCatalog();
  const progress = emptyProgress();
  if (opts.hintsShown) progress.missions['demo/demo00/ex00'] = { done: false, hintsShown: opts.hintsShown, steps: [] };
  let hints = opts.hintsShown ?? 0;
  const course = stubCourse(catalog, progress, {
    revealHint: vi.fn(async () => { hints = Math.min(3, hints + 1); return hints; }),
    verify: vi.fn(async () => opts.report ?? { ok: true, items: [] }),
  });
  const demo = catalog.courses[0];
  const onOpen = vi.fn();
  render(
    <CourseProvider>
      <MissionPanel
        mission={{ ref: EX00, info: info(demo.modules[0].missions[0], opts.given),  glossary: demo.glossary, dir: 'demo/demo00/ex00', next: EX01 }}
        onOpen={onOpen}
      />
    </CourseProvider>,
  );
  await screen.findByRole('heading', { name: /Le fichier z/ });
  return { course, onOpen };
}

describe('MissionPanel', () => {
  it('shows the idea with its glossary word and the file to hand in', async () => {
    await renderPanel();
    expect(screen.getByRole('button', { name: 'fichier' })).toBeTruthy();
    expect(screen.getByText('~/Forty/demo/demo00/ex00')).toBeTruthy();
    expect(screen.getByText('z', { selector: '.rendu code' })).toBeTruthy();
  });

  it('shows where the given files are, only when there are some', async () => {
    await renderPanel();
    expect(screen.getByText(/Fichiers fournis/)).toBeTruthy();
    expect(screen.getByText('~/Forty/demo/demo00/fournis/ex00')).toBeTruthy();
    cleanup();
    await renderPanel({ given: null });
    expect(screen.queryByText(/Fichiers fournis/)).toBeNull();
  });

  it('explains one example line at a time', async () => {
    await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'echo A > a' }));
    expect(screen.getByRole('note').textContent).toContain('Écrit A dans le fichier a.');
    fireEvent.click(screen.getByRole('button', { name: 'cat a' }));
    expect(screen.getAllByRole('note')).toHaveLength(1);
    expect(screen.getByRole('note').textContent).toContain("Affiche ce qu'il y a dans a.");
  });

  it('reveals hints one by one, up to 3', async () => {
    const { course } = await renderPanel();
    const btn = screen.getByRole('button', { name: '💡 Je bloque' });
    fireEvent.click(btn);
    expect(await screen.findByText('Indice 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '💡 Je bloque' }));
    await screen.findByText('Indice 2');
    fireEvent.click(screen.getByRole('button', { name: '💡 Je bloque' }));
    await screen.findByText('Indice 3');
    expect(course.revealHint).toHaveBeenCalledTimes(3);
    const done = screen.getByRole('button', { name: "Plus d'indice" });
    expect(done).toHaveProperty('disabled', true);
  });

  it('shows hints already revealed', async () => {
    await renderPanel({ hintsShown: 2 });
    expect(await screen.findByText('Indice 2')).toBeTruthy();
    expect(screen.queryByText('Indice 3')).toBeNull();
  });

  it('saves ticked steps', async () => {
    const { course } = await renderPanel();
    fireEvent.click(screen.getAllByRole('checkbox')[1]);
    expect(course.setSteps).toHaveBeenCalledWith(EX00, [1]);
  });

  it('reloads the progress after a step or a hint, so coming back shows them', async () => {
    const { course } = await renderPanel();
    const before = (course.progress as ReturnType<typeof vi.fn>).mock.calls.length;
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    await waitFor(() => expect((course.progress as ReturnType<typeof vi.fn>).mock.calls.length).toBe(before + 1));
    fireEvent.click(screen.getByRole('button', { name: '💡 Je bloque' }));
    await waitFor(() => expect((course.progress as ReturnType<typeof vi.fn>).mock.calls.length).toBe(before + 2));
  });

  it('gives one hint per click, even on a double-click', async () => {
    const { course } = await renderPanel();
    const btn = screen.getByRole('button', { name: '💡 Je bloque' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await screen.findByText('Indice 1');
    expect(course.revealHint).toHaveBeenCalledTimes(1);
  });

  it('saves the open file before checking it', async () => {
    const order: string[] = [];
    const { course } = await renderPanel();
    (course.verify as ReturnType<typeof vi.fn>).mockImplementation(async () => { order.push('verify'); return { ok: true, items: [] }; });
    const off = registerFlush(async () => { await new Promise((r) => setTimeout(r, 20)); order.push('save'); });
    fireEvent.click(screen.getByRole('button', { name: '✓ Vérifier' }));
    await screen.findByText('Bravo ! Mission réussie.');
    off();
    expect(order).toEqual(['save', 'verify']);
  });

  it('explains a failed check', async () => {
    await renderPanel({
      report: { ok: false, items: [{ name: 'z contient Z', ok: false, message: "Le contenu de `z` n'est pas le bon.", hint: 'Relis.', detail: 'Attendu : "Z\\n"' }] },
    });
    fireEvent.click(screen.getByRole('button', { name: '✓ Vérifier' }));
    expect(await screen.findByText('z contient Z')).toBeTruthy();
    expect(screen.getByText('❌')).toBeTruthy();
    expect(screen.getByText('Relis.')).toBeTruthy();
    expect(screen.getByText('Détail')).toBeTruthy();
    expect(screen.getByText(/Le contenu de/).textContent).toBe("Le contenu de z n'est pas le bon.");
  });

  it('celebrates a passed mission and offers the next one', async () => {
    const { onOpen } = await renderPanel({ report: { ok: true, items: [{ name: 'z contient Z', ok: true }] } });
    fireEvent.click(screen.getByRole('button', { name: '✓ Vérifier' }));
    expect(await screen.findByText('Bravo ! Mission réussie.')).toBeTruthy();
    expect(screen.getByText('✅')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mission suivante →' }));
    expect(onOpen).toHaveBeenCalledWith(EX01);
  });
});
