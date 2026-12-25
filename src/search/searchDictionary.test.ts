import { describe, expect, it } from 'vitest';
import type { DictionaryWord } from '../data/loadDictionary';
import {
  buildSearchIndex,
  extractGrammarForms,
  getAvailableDiacriticVariants,
  getAvailableNextLetters,
  normalizeGreekPlain,
  searchDictionary,
} from './searchDictionary';

describe('normalizeGreekPlain', () => {
  it('strips polytonic accents, breathings, and iota subscript', () => {
    expect(normalizeGreekPlain('λέγω')).toBe('λεγω');
    expect(normalizeGreekPlain('ᾄδω')).toBe('αδω');
    expect(normalizeGreekPlain('Ἀθήνη')).toBe('αθηνη');
  });
});

describe('extractGrammarForms', () => {
  it('extracts Greek tokens outside acronym tags and articles', () => {
    const html =
      '<acronym title="futurum">fut.</acronym> λέξω, ἐρῶ, <acronym title="aoristus">aor.</acronym> εἶπον, ὁ';
    expect(extractGrammarForms(html)).toEqual(['λέξω', 'ἐρῶ', 'εἶπον']);
  });
});

describe('searchDictionary 4-tier ranking', () => {
  const sample: DictionaryWord[] = [
    {
      headword: 'λόγος',
      plain: 'λογος',
      entries: [{ grammar: 'ὁ', description: 'žodis' }],
    },
    {
      headword: 'λέγω',
      plain: 'λεγω',
      entries: [
        {
          grammar: '<acronym title="aor.">aor.</acronym> εἶπον, λέξω',
          description: 'kalbėti',
        },
      ],
    },
    {
      headword: 'εἶπον',
      plain: 'ειπον',
      entries: [{ description: 'žr. λέγω' }],
    },
    {
      headword: 'εἰπόμην',
      plain: 'ειπομην',
      entries: [{ description: 'test' }],
    },
    {
      headword: 'λέγων',
      plain: 'λεγων',
      entries: [{ grammar: 'οντος', description: 'sakantis' }],
    },
  ];

  const index = buildSearchIndex(sample);

  it('ranks exact base > exact form > plain base > plain form', () => {
    // Querying εἶπον: exact base 'εἶπον' first, then exact form 'λέγω' (has εἶπον)
    const exactResults = searchDictionary(index, 'εἶπον').map((w) => w.headword);
    expect(exactResults).toEqual(['εἶπον', 'λέγω']);

    // Querying plain 'λεγ': plain base prefix ('λέγω', 'λέγων')
    const plainBase = searchDictionary(index, 'λεγ').map((w) => w.headword);
    expect(plainBase).toEqual(['λέγω', 'λέγων']);

    // Querying plain 'λεξ': matches 'λέγω' via supplementary form 'λέξω' (tier 4)
    const plainForm = searchDictionary(index, 'λεξ').map((w) => w.headword);
    expect(plainForm).toEqual(['λέγω']);
  });

  it('places plain base match ahead of plain supplementary form match', () => {
    const custom: DictionaryWord[] = [
      {
        headword: 'ἄλλος',
        plain: 'αλλος',
        entries: [{ grammar: 'καλός', description: 'kitas' }],
      },
      {
        headword: 'καλός',
        plain: 'καλος',
        entries: [{ description: 'gražus' }],
      },
    ];
    const customIndex = buildSearchIndex(custom);
    // Plain query 'καλ' matches 'καλός' as plain base (tier 3) and 'ἄλλος' as plain form (tier 4)
    expect(searchDictionary(customIndex, 'καλ').map((w) => w.headword)).toEqual([
      'καλός',
      'ἄλλος',
    ]);
  });
});

describe('getAvailableNextLetters', () => {
  const sample: DictionaryWord[] = [
    {
      headword: 'λόγος',
      plain: 'λογος',
      entries: [{ grammar: 'ὁ', description: 'žodis' }],
    },
    {
      headword: 'λέγω',
      plain: 'λεγω',
      entries: [{ grammar: 'εἶπον', description: 'kalbėti' }],
    },
  ];
  const index = buildSearchIndex(sample);

  it('returns only valid next letters for empty and non-empty prefixes', () => {
    expect(getAvailableNextLetters(index, '')).toEqual(new Set(['λ', 'ε']));
    expect(getAvailableNextLetters(index, 'λ')).toEqual(new Set(['ο', 'ε']));
    expect(getAvailableNextLetters(index, 'λέ')).toEqual(new Set(['γ']));
    expect(getAvailableNextLetters(index, 'ζ')).toEqual(new Set());
  });
});

describe('per-character prefix narrowing & diacritic variants', () => {
  const sample: DictionaryWord[] = [
    {
      headword: 'ὠθέω',
      plain: 'ωθεω',
      entries: [{ description: 'stumti' }],
    },
    {
      headword: 'ὡραῖος',
      plain: 'ωραιος',
      entries: [{ description: 'gražus' }],
    },
    {
      headword: 'λέγω',
      plain: 'λεγω',
      entries: [{ grammar: 'εἶπον', description: 'kalbėti' }],
    },
  ];
  const index = buildSearchIndex(sample);

  it('suggests diacritic narrowing options only when the last typed letter is plain', () => {
    expect(getAvailableDiacriticVariants(index, '')).toEqual([]);
    expect(getAvailableDiacriticVariants(index, 'ω')).toEqual(['ὠ', 'ὡ']);
    expect(getAvailableDiacriticVariants(index, 'ὠ')).toEqual([]);
    expect(getAvailableDiacriticVariants(index, 'λε')).toEqual(['έ']);
    expect(getAvailableDiacriticVariants(index, 'ει')).toEqual(['ἶ']);
  });

  it('narrows search results and next letters strictly by typed diacritics', () => {
    expect(searchDictionary(index, 'ω').map((w) => w.headword)).toEqual([
      'ὠθέω',
      'ὡραῖος',
    ]);
    expect(searchDictionary(index, 'ὠ').map((w) => w.headword)).toEqual([
      'ὠθέω',
    ]);
    // Plain later letters still match accented letters in the word (ε matches έ in ὠθέω)
    expect(searchDictionary(index, 'ὠθε').map((w) => w.headword)).toEqual([
      'ὠθέω',
    ]);
    expect(getAvailableNextLetters(index, 'ὠ')).toEqual(new Set(['θ']));
  });
});

