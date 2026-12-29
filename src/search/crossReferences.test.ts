import { describe, expect, it } from 'vitest';
import type { DictionaryWord } from '../data/loadDictionary';
import {
  buildHeadwordLookup,
  extractCrossReferenceTargets,
  normalizeCrossRefKey,
  resolveCrossReferences,
} from './crossReferences';

describe('normalizeCrossRefKey', () => {
  it('strips macrons and breves while preserving accents and breathings', () => {
    expect(normalizeCrossRefKey('Βορέᾱς')).toBe('Βορέας');
    expect(normalizeCrossRefKey('γῠνή')).toBe('γυνή');
    expect(normalizeCrossRefKey('βιός')).not.toBe(normalizeCrossRefKey('βίος'));
  });
});

describe('extractCrossReferenceTargets', () => {
  it('extracts single bold target', () => {
    expect(extractCrossReferenceTargets('= <b>τόξον</b>')).toEqual(['τόξον']);
  });

  it('extracts multiple bold targets', () => {
    expect(extractCrossReferenceTargets('= <b>Ἕως</b>, <b>Ἠώς</b>')).toEqual([
      'Ἕως',
      'Ἠώς',
    ]);
  });

  it('extracts bold target with trailing gloss or article', () => {
    expect(extractCrossReferenceTargets('= <b>θέω</b> bėgti')).toEqual(['θέω']);
    expect(extractCrossReferenceTargets('= τὰ <b>δεύτερα</b>')).toEqual(['δεύτερα']);
  });

  it('extracts unbolded Greek target', () => {
    expect(extractCrossReferenceTargets('= γῆ')).toEqual(['γῆ']);
    expect(extractCrossReferenceTargets('= ζέω, virti')).toEqual(['ζέω']);
  });

  it('ignores non-Greek or non-leading equals', () => {
    expect(extractCrossReferenceTargets('= 9; ‚θ = 9000')).toEqual([]);
    expect(extractCrossReferenceTargets('žodis = kalba')).toEqual([]);
    expect(extractCrossReferenceTargets('')).toEqual([]);
  });
});

describe('resolveCrossReferences', () => {
  const words: DictionaryWord[] = [
    { headword: 'βιός', plain: 'βιος', entries: [{ grammar: 'ὁ', description: '= <b>τόξον</b>' }] },
    { headword: 'βίος', plain: 'βιος', entries: [{ grammar: 'ὁ', description: 'gyvenimas' }] },
    { headword: 'τόξον', plain: 'τοξον', entries: [{ grammar: 'τό', description: 'lankas' }] },
    { headword: 'Βορέας', plain: 'βορεας', entries: [{ grammar: 'ὁ', description: 'šiaurės vėjas' }] },
    { headword: 'Βορρᾶς', plain: 'βορρας', entries: [{ grammar: 'ὁ', description: '= <b>Βορέᾱς</b>' }] },
    { headword: 'βαθυδίνης', plain: 'βαθυδινης', entries: [{ description: '= <b>βαθυδίνης</b>' }] },
  ];
  const lookup = buildHeadwordLookup(words);

  it('resolves exact accented target without confusing βιός and βίος', () => {
    const refs = resolveCrossReferences('= <b>τόξον</b>', 'βιός', lookup);
    expect(refs.map((w) => w.headword)).toEqual(['τόξον']);
  });

  it('matches targets with macrons/breves against dictionary headwords', () => {
    const refs = resolveCrossReferences('= <b>Βορέᾱς</b>', 'Βορρᾶς', lookup);
    expect(refs.map((w) => w.headword)).toEqual(['Βορέας']);
  });

  it('skips self-references and already visited words', () => {
    expect(resolveCrossReferences('= <b>βαθυδίνης</b>', 'βαθυδίνης', lookup)).toEqual([]);
    expect(
      resolveCrossReferences('= <b>τόξον</b>', 'βιός', lookup, new Set(['τόξον'])),
    ).toEqual([]);
  });
});
