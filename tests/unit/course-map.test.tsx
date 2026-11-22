// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CourseProvider } from '../../src/renderer/state/course-context';
import { CourseMap } from '../../src/renderer/components/CourseMap';
import { Markup } from '../../src/renderer/components/Markup';
import { emptyProgress, fixtureCatalog, run, stubCourse } from './fixtures/course-ui';

afterEach(cleanup);

async function renderMap(progress = emptyProgress(), catalogError?: Error) {
  stubCourse(catalogError ?? (await fixtureCatalog()), progress);
  const onOpenModule = vi.fn();
  const onOpenScratch = vi.fn();
  render(<CourseProvider><CourseMap onOpenModule={onOpenModule} onOpenScratch={onOpenScratch} /></CourseProvider>);
  return { onOpenModule, onOpenScratch };
}

describe('CourseMap', () => {
  it('shows which courses are open and which are locked', async () => {
    await renderMap();
    const demo = await screen.findByRole('region', { name: 'Démo' });
    expect(demo.textContent).toContain('Ouvert');
    const suite = screen.getByRole('region', { name: 'Suite' });
    expect(suite.textContent).toContain('🔒 Finis Démo pour l\'ouvrir');
  });

  it('opens unlocked modules only', async () => {
    const { onOpenModule } = await renderMap();
    fireEvent.click(await screen.findByRole('button', { name: /Démo 00/ }));
    expect(onOpenModule).toHaveBeenCalledWith({ course: 'demo', module: 'demo00' });
    expect(screen.getByRole('button', { name: /Démo 01/ })).toHaveProperty('disabled', true);
  });

  it('shows the best grade of a module', async () => {
    const p = emptyProgress();
    p.modules['demo/demo00'] = { runs: [run(1, 30), run(2, 70)], validated: true };
    await renderMap(p);
    expect((await screen.findByRole('button', { name: /Démo 00/ })).textContent).toContain('70/100');
  });

  it('has a Brouillon card', async () => {
    const { onOpenScratch } = await renderMap();
    fireEvent.click(await screen.findByRole('button', { name: /Brouillon/ }));
    expect(onOpenScratch).toHaveBeenCalled();
  });

  it('explains when the courses cannot load', async () => {
    await renderMap(emptyProgress(), new Error("Error invoking remote method 'course:catalog': Error: shell/course.json : JSON invalide"));
    expect(await screen.findByText('Les cours n\'ont pas pu être chargés.')).toBeTruthy();
    expect(screen.getByText('shell/course.json : JSON invalide')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Brouillon/ })).toBeTruthy();
  });
});

describe('Markup', () => {
  it('shows glossary words with their definition on focus', () => {
    render(<Markup text="Un [[fichier]] et `ls` et **gras** <b>x</b>" glossary={{ fichier: 'Une boîte qui garde du texte.' }} />);
    const term = screen.getByRole('button', { name: 'fichier' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.focus(term);
    expect(screen.getByRole('tooltip').textContent).toBe('Une boîte qui garde du texte.');
    fireEvent.keyDown(term, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(document.querySelector('code')?.textContent).toBe('ls');
    expect(document.querySelector('strong')?.textContent).toBe('gras');
    expect(document.querySelector('b')).toBeNull();
    expect(document.body.textContent).toContain('<b>x</b>');
  });
});
