import { describe, expect, it } from 'vitest';
import { glossaryTerms, parseInline } from '@shared/markup';

describe('parseInline', () => {
  it('reads code and bold', () => {
    expect(parseInline('Tape `ls` puis **Entrée**')).toEqual([
      { t: 'text', v: 'Tape ' },
      { t: 'code', v: 'ls' },
      { t: 'text', v: ' puis ' },
      { t: 'bold', v: 'Entrée' },
    ]);
  });

  it('reads glossary terms, with an optional label', () => {
    expect(parseInline('Un [[dossier]] et des [[fichiers|Fichier]]')).toEqual([
      { t: 'text', v: 'Un ' },
      { t: 'term', label: 'dossier', key: 'dossier' },
      { t: 'text', v: ' et des ' },
      { t: 'term', label: 'fichiers', key: 'fichier' },
    ]);
  });

  it('keeps unclosed markers as text', () => {
    expect(parseInline('a ` b')).toEqual([{ t: 'text', v: 'a ` b' }]);
    expect(parseInline('[[x')).toEqual([{ t: 'text', v: '[[x' }]);
    expect(parseInline('**gras')).toEqual([{ t: 'text', v: '**gras' }]);
    expect(parseInline('')).toEqual([]);
  });

  it('never turns HTML into anything but text', () => {
    expect(parseInline('<b>hi</b>')).toEqual([{ t: 'text', v: '<b>hi</b>' }]);
  });
});

describe('glossaryTerms', () => {
  it('lists the lower-cased keys', () => {
    expect(glossaryTerms('[[A]] et [[b|C]]')).toEqual(['a', 'c']);
  });
});
