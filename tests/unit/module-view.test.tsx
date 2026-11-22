// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MoulinetteOutcome } from '@shared/course';
import { CourseProvider } from '../../src/renderer/state/course-context';
import { ModuleView } from '../../src/renderer/components/ModuleView';
import { emptyProgress, fixtureCatalog, run, stubCourse } from './fixtures/course-ui';

afterEach(cleanup);

const D00 = { course: 'demo', module: 'demo00' };

async function renderModule(opts: { progress?: ReturnType<typeof emptyProgress>; outcome?: MoulinetteOutcome } = {}) {
  const course = stubCourse(await fixtureCatalog(), opts.progress ?? emptyProgress(), {
    submit: vi.fn(async () => ({
      ok: true, message: "C'est rendu ✓",
      steps: [
        { command: 'git add -A', explain: 'Enveloppe.', ok: true, output: '' },
        { command: 'git commit -m "rendu"', explain: 'Photo.', ok: true, output: '1 file changed' },
        { command: 'git push origin main', explain: 'Envoi.', ok: true, output: '' },
      ],
    })),
    moulinette: vi.fn(async () => opts.outcome ?? { status: 'nothing' as const }),
  });
  const onOpenMission = vi.fn();
  render(<CourseProvider><ModuleView module={D00} cooldownMin={15} onOpenMission={onOpenMission} /></CourseProvider>);
  await screen.findByRole('heading', { name: 'Démo 00' });
  return { course, onOpenMission };
}

describe('ModuleView', () => {
  it('lists the missions and opens the unlocked ones', async () => {
    const { onOpenMission } = await renderModule();
    fireEvent.click(screen.getByRole('button', { name: /Le fichier z/ }));
    expect(onOpenMission).toHaveBeenCalledWith({ ...D00, mission: 'ex00' });
    expect(screen.getByRole('button', { name: /Bonjour/ })).toHaveProperty('disabled', true);
  });

  it('hands in and shows each explained command', async () => {
    const { course } = await renderModule();
    fireEvent.click(screen.getByRole('button', { name: 'Rendre' }));
    expect(await screen.findByText("C'est rendu ✓")).toBeTruthy();
    expect(course.submit).toHaveBeenCalledWith(D00);
    for (const c of ['git add -A', 'git commit -m "rendu"', 'git push origin main']) expect(screen.getByText(c)).toBeTruthy();
  });

  it('shows the grade and both traces', async () => {
    const r = {
      ...run(Date.now(), 50), raw: '= ex00 ===\nOK :D',
      entries: [
        { mission: 'ex00', status: 'ok' as const, points: 50, simple: 'Bravo, tout est juste.' },
        { mission: 'ex01', status: 'ko' as const, points: 0, simple: "Ton script n'affiche pas ce qu'il faut." },
      ],
    };
    await renderModule({ outcome: { status: 'done', run: r, validated: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Lancer la Moulinette' }));
    expect(await screen.findByText('50/100')).toBeTruthy();
    expect(screen.getByText('Module validé 🎉')).toBeTruthy();
    expect(screen.getByLabelText('Trace').textContent).toContain('OK :D');
    const plain = screen.getByLabelText('En clair').textContent!;
    expect(plain).toContain('Bravo, tout est juste.');
    expect(plain).toContain("Ton script n'affiche pas ce qu'il faut.");
  });

  it('asks to wait after a run', async () => {
    const p = emptyProgress();
    p.modules['demo/demo00'] = { runs: [run(Date.now() - 5 * 60_000, 20)], validated: false };
    await renderModule({ progress: p });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Lancer la Moulinette' })).toHaveProperty('disabled', true));
    expect(screen.getByText('Tu pourras relancer la Moulinette dans 10 min.')).toBeTruthy();
    expect(screen.getByText(/20\/100/)).toBeTruthy();
  });

  it('says when nothing was handed in', async () => {
    await renderModule({ outcome: { status: 'nothing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lancer la Moulinette' }));
    expect(await screen.findByText("Tu n'as encore rien rendu.")).toBeTruthy();
  });
});
