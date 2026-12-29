import { describe, expect, it } from 'vitest';
import type { DictionaryWord } from '../data/loadDictionary';
import {
  buildSearchIndex,
  extractGrammarForms,
  getAvailableDiacritics,
  getAvailableNextLetters,
  hydrateSearchIndex,
  normalizeGreekPlain,
  searchDictionary,
  type PrecompiledSearchIndex,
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

  it('places plain exact morphological form match ahead of plain base prefix match', () => {
    const custom: DictionaryWord[] = [
      {
        headword: 'εἰπόντες',
        plain: 'ειποντες',
        entries: [{ description: 'prefix headword' }],
      },
      {
        headword: 'λέγω',
        plain: 'λεγω',
        entries: [{ grammar: 'aor. εἶπον', description: 'kalbėti' }],
      },
    ];
    const customIndex = buildSearchIndex(custom);
    // Plain query 'ειπον' matches 'λέγω' as exact plain form (εἶπον) and 'εἰπόντες' only as prefix
    expect(searchDictionary(customIndex, 'ειπον').map((w) => w.headword)).toEqual([
      'λέγω',
      'εἰπόντες',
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

describe('composable diacritic narrowing & subset matching', () => {
  const sample: DictionaryWord[] = [
    {
      headword: 'ὼς',
      plain: 'ως',
      entries: [{ description: 'taip (ὼ)' }],
    },
    {
      headword: 'ῲ',
      plain: 'ω',
      entries: [{ description: 'kuriam (ῲ)' }],
    },
    {
      headword: 'ὠθέω',
      plain: 'ωθεω',
      entries: [{ description: 'stumti' }],
    },
  ];
  const index = buildSearchIndex(sample);

  it('narrows search with composable diacritic subsets (ὼ finds ὼ and ῲ; ῲ finds only ῲ)', () => {
    expect(searchDictionary(index, 'ω').map((w) => w.headword)).toEqual([
      'ῲ',
      'ὼς',
      'ὠθέω',
    ]);
    expect(searchDictionary(index, 'ὼ').map((w) => w.headword)).toEqual([
      'ῲ',
      'ὼς',
    ]);
    expect(searchDictionary(index, 'ῲ').map((w) => w.headword)).toEqual(['ῲ']);
    expect(searchDictionary(index, 'ὠθε').map((w) => w.headword)).toEqual([
      'ὠθέω',
    ]);
  });

  it('computes remaining composable diacritics for the last typed letter', () => {
    expect(getAvailableDiacritics(index, '')).toEqual(new Set());
    expect(getAvailableDiacritics(index, 'ω')).toEqual(
      new Set(['\u0300', '\u0345', '\u0313']),
    );
    expect(getAvailableDiacritics(index, 'ὼ')).toEqual(new Set(['\u0345']));
    expect(getAvailableDiacritics(index, 'ῲ')).toEqual(new Set());
    expect(getAvailableDiacritics(index, 'ὠθ')).toEqual(new Set());
  });

  it('hydrates a precompiled index identically to buildSearchIndex', () => {
    const precompiled: PrecompiledSearchIndex = {
      items: [
        ['ως', [8, 0], [], [], []],
        ['ω', [40], [], [], []],
        ['ωθεω', [1, 0, 4, 0], [], [], []],
      ],
      trie: [
        0,
        [],
        [],
        {
          ω: [
            41,
            [0, 1, 2],
            [],
            {
              ς: [0, [0], [], {}],
              θ: [0, [2], [], { ε: [4, [2], [], { ω: [0, [2], [], {}] }] }],
            },
          ],
        },
      ],
    };

    const hydrated = hydrateSearchIndex(sample, precompiled);
    expect(searchDictionary(hydrated, 'ὼ').map((w) => w.headword)).toEqual([
      'ῲ',
      'ὼς',
    ]);
    expect(getAvailableNextLetters(hydrated, 'ω')).toEqual(new Set(['ς', 'θ']));
    expect(getAvailableDiacritics(hydrated, 'ω')).toEqual(
      new Set(['\u0300', '\u0345', '\u0313']),
    );
  });
});

describe('precomputed forms array indexing', () => {
  it('uses word.forms instead of raw grammar tokens when precomputed', () => {
    const words: DictionaryWord[] = [
      {
        headword: 'δίοδος',
        plain: 'διοδος',
        forms: [],
        entries: [{ grammar: 'ου, ἡ [διά, ὁδός]', description: 'praėjimas' }],
      },
      {
        headword: 'ὁδός',
        plain: 'οδος',
        forms: [],
        entries: [{ grammar: 'οῦ, ἡ', description: 'kelias' }],
      },
      {
        headword: 'αἰνέω',
        plain: 'αινεω',
        forms: ['αἰνήσω', 'ᾔνησα'],
        entries: [{ grammar: 'fut. αἰνήσω, aor. ᾔνησα', description: 'girti' }],
      },
    ];

    const index = buildSearchIndex(words);
    // Searching 'ου' or 'ὁδός' must not match 'δίοδος' via grammar endings or etymology
    expect(searchDictionary(index, 'ου')).toEqual([]);
    expect(searchDictionary(index, 'ὁδός').map((w) => w.headword)).toEqual([
      'ὁδός',
    ]);
    // Searching precomputed verb form 'ᾔνησα' finds 'αἰνέω'
    expect(searchDictionary(index, 'ᾔνησα').map((w) => w.headword)).toEqual([
      'αἰνέω',
    ]);
    // Keyboard next-letter filter only exposes 'δ' after 'ο', not 'υ' from '-ου'
    expect(getAvailableNextLetters(index, 'ο')).toEqual(new Set(['δ']));
  });
});


