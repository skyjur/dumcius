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

  it('extracts žr. targets with acronym tags, glosses, qualifiers, and arba lists', () => {
    expect(
      extractCrossReferenceTargets('<acronym title="žiūrėkite">žr.</acronym> λέχω (guldyti, migdyti)'),
    ).toEqual(['λέχω']);
    expect(extractCrossReferenceTargets('žr. <b>εἴκω</b>')).toEqual(['εἴκω']);
    expect(
      extractCrossReferenceTargets('žr. <b>ἀγορά</b> <i>arba</i> <b>ἐκκλησία</b>'),
    ).toEqual(['ἀγορά', 'ἐκκλησία']);
    expect(
      extractCrossReferenceTargets('žr. <acronym title="su kontrakcija">contr.</acronym> <b>εὔχρους</b>'),
    ).toEqual(['εὔχρους']);
  });

  it('extracts nuo targets with optional leading acronyms or dangling closing tag', () => {
    expect(extractCrossReferenceTargets('nuo</i> ζώνη')).toEqual(['ζώνη']);
    expect(extractCrossReferenceTargets('nuo</i> <b>φεύγω</b>')).toEqual(['φεύγω']);
    expect(
      extractCrossReferenceTargets(
        '<acronym title="comparativus, aukštesnysis laipsnis">comp.</acronym> nuo θεῖος',
      ),
    ).toEqual(['θεῖος']);
  });

  it('extracts cross-references from numbered sub-senses', () => {
    expect(
      extractCrossReferenceTargets(
        '<span class="r1">1.</span> = <b>δῶμα</b>; <span class="r1">2.</span> = <b>τειχίον</b>',
      ),
    ).toEqual(['δῶμα', 'τειχίον']);
    expect(
      extractCrossReferenceTargets(
        '<span class="r1">1.</span> užsienio; <span class="r1">2.</span> žr. <b>ἔκτοπος</b>',
      ),
    ).toEqual(['ἔκτοπος']);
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
    { headword: 'λέχω', plain: 'λεχω', entries: [{ description: 'guldyti, migdyti' }] },
  ];
  const lookup = buildHeadwordLookup(words);

  it('resolves exact accented target without confusing βιός and βίος', () => {
    const refs = resolveCrossReferences('= <b>τόξον</b>', 'βιός', lookup);
    expect(refs.map((w) => w.headword)).toEqual(['τόξον']);
  });

  it('resolves žr. acronym target with parenthetical gloss', () => {
    const refs = resolveCrossReferences(
      '<acronym title="žiūrėkite">žr.</acronym> λέχω (guldyti, migdyti)',
      'λέγω',
      lookup,
    );
    expect(refs.map((w) => w.headword)).toEqual(['λέχω']);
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
