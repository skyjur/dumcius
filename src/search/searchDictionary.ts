import type { DictionaryWord } from '../data/loadDictionary';

export interface IndexedWord {
  word: DictionaryWord;
  headwordLower: string;
  headwordUnits: string[];
  plainLower: string;
  formsLower: string[];
  formsUnits: string[][];
  formsPlainLower: string[];
}

const ARTICLES = new Set(['ὁ', 'ἡ', 'τό', 'οἱ', 'αἱ', 'τά', 'τοῦ', 'τῆς', 'τῶν']);

/**
 * Strip Greek polytonic diacritics (accents, breathings, iota subscript, etc.)
 * and lowercase for accent-insensitive search.
 */
export function normalizeGreekPlain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .trim();
}

/**
 * Split a Greek string into base-letter + combining-diacritic units.
 */
export function splitGreekUnits(text: string): string[] {
  return text.match(/[\s\S][\u0300-\u036f]*/g) ?? [];
}

const COMBINING_MARKS_RE = /[\u0300-\u036f]/g;

/**
 * Decompose a single Greek character unit into its lowercase base letter
 * and its set of combining diacritic marks.
 */
export function decomposeGreekUnit(unit: string): {
  base: string;
  marks: Set<string>;
} {
  const nfd = unit.normalize('NFD').toLowerCase();
  const marks = new Set<string>();
  const base = nfd.replace(COMBINING_MARKS_RE, (mark) => {
    marks.add(mark);
    return '';
  });
  return { base, marks };
}

/**
 * Per-character prefix match with composable diacritic subset semantics:
 *   - Base letter must match (accent-insensitively).
 *   - Every diacritic mark present on the query character must be present
 *     on the word character (e.g. 'ω' matches ω/ὼ/ῲ; 'ὼ' matches ὼ/ῲ; 'ῲ' matches ῲ).
 */
export function matchesGreekPrefix(
  wordUnits: string[],
  queryUnits: string[],
): boolean {
  if (wordUnits.length < queryUnits.length) return false;
  for (let i = 0; i < queryUnits.length; i++) {
    const qUnit = queryUnits[i];
    const wUnit = wordUnits[i];
    if (wUnit === qUnit) continue;
    const q = decomposeGreekUnit(qUnit);
    if (q.marks.size === 0) {
      if (normalizeGreekPlain(wUnit) !== q.base) return false;
    } else {
      const w = decomposeGreekUnit(wUnit);
      if (w.base !== q.base) return false;
      for (const mark of q.marks) {
        if (!w.marks.has(mark)) return false;
      }
    }
  }
  return true;
}

/**
 * Extract Greek-script word tokens from a grammar HTML snippet,
 * excluding <acronym>...</acronym> tags and standalone articles.
 */
export function extractGrammarForms(grammarHtml: string): string[] {
  if (!grammarHtml) return [];
  const withoutAcronyms = grammarHtml
    .replace(/<acronym[^>]*>.*?<\/acronym>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

  const matches = withoutAcronyms.match(/[\u0370-\u03FF\u1F00-\u1FFF]+/g);
  if (!matches) return [];

  const seen = new Set<string>();
  const forms: string[] = [];
  for (const token of matches) {
    if (ARTICLES.has(token)) continue;
    if (!seen.has(token)) {
      seen.add(token);
      forms.push(token);
    }
  }
  return forms;
}

export function buildSearchIndex(words: DictionaryWord[]): IndexedWord[] {
  return words.map((word) => {
    const formSet = new Set<string>();
    const formsUnits: string[][] = [];
    const formsPlainLower: string[] = [];

    for (const entry of word.entries) {
      if (!entry.grammar) continue;
      for (const form of extractGrammarForms(entry.grammar)) {
        const lower = form.toLowerCase();
        if (!formSet.has(lower)) {
          formSet.add(lower);
          formsUnits.push(splitGreekUnits(lower));
          formsPlainLower.push(normalizeGreekPlain(lower));
        }
      }
    }

    const headwordLower = word.headword.toLowerCase();
    return {
      word,
      headwordLower,
      headwordUnits: splitGreekUnits(headwordLower),
      plainLower: word.plain.toLowerCase(),
      formsLower: Array.from(formSet),
      formsUnits,
      formsPlainLower,
    };
  });
}

/**
 * 4-tier Greek prefix search:
 *   1. Exact base form (headword === query)
 *   2. Exact supplementary grammar form (form === query)
 *   3. Per-character prefix match on base form (exact plain first)
 *   4. Per-character prefix match on supplementary grammar forms (exact plain first)
 */
export function searchDictionary(
  index: IndexedWord[],
  rawQuery: string,
): DictionaryWord[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];

  const queryPlain = normalizeGreekPlain(query);
  if (!queryPlain) return [];

  const queryUnits = splitGreekUnits(query);

  const tier1ExactBase: DictionaryWord[] = [];
  const tier2ExactForm: DictionaryWord[] = [];
  const tier3PlainBaseExact: DictionaryWord[] = [];
  const tier3PlainBasePrefix: DictionaryWord[] = [];
  const tier4PlainFormExact: DictionaryWord[] = [];
  const tier4PlainFormPrefix: DictionaryWord[] = [];

  for (const item of index) {
    if (item.headwordLower === query) {
      tier1ExactBase.push(item.word);
      continue;
    }

    if (item.formsLower.includes(query)) {
      tier2ExactForm.push(item.word);
      continue;
    }

    if (matchesGreekPrefix(item.headwordUnits, queryUnits)) {
      if (item.plainLower === queryPlain) {
        tier3PlainBaseExact.push(item.word);
      } else {
        tier3PlainBasePrefix.push(item.word);
      }
      continue;
    }

    let matchedExactPlainForm = false;
    let matchedPrefixForm = false;
    for (let i = 0; i < item.formsUnits.length; i++) {
      if (matchesGreekPrefix(item.formsUnits[i], queryUnits)) {
        matchedPrefixForm = true;
        if (item.formsPlainLower[i] === queryPlain) {
          matchedExactPlainForm = true;
          break;
        }
      }
    }

    if (matchedExactPlainForm) {
      tier4PlainFormExact.push(item.word);
    } else if (matchedPrefixForm) {
      tier4PlainFormPrefix.push(item.word);
    }
  }

  return [
    ...tier1ExactBase,
    ...tier2ExactForm,
    ...tier3PlainBaseExact,
    ...tier3PlainBasePrefix,
    ...tier4PlainFormExact,
    ...tier4PlainFormPrefix,
  ];
}

/**
 * Compute the set of next Greek letters (lowercase, unaccented) that yield
 * at least one dictionary match when appended to the current query.
 */
export function getAvailableNextLetters(
  index: IndexedWord[],
  rawQuery: string,
): Set<string> {
  const enabled = new Set<string>();
  if (index.length === 0) return enabled;

  const query = rawQuery.trim().toLowerCase();
  const queryUnits = splitGreekUnits(query);
  const nextIdx = queryUnits.length;

  for (const item of index) {
    if (
      item.headwordUnits.length > nextIdx &&
      matchesGreekPrefix(item.headwordUnits, queryUnits)
    ) {
      const nextChar = item.plainLower[nextIdx];
      if (nextChar) enabled.add(nextChar);
    }
    for (let i = 0; i < item.formsUnits.length; i++) {
      if (
        item.formsUnits[i].length > nextIdx &&
        matchesGreekPrefix(item.formsUnits[i], queryUnits)
      ) {
        const nextChar = item.formsPlainLower[i][nextIdx];
        if (nextChar) enabled.add(nextChar);
      }
    }
  }

  return enabled;
}

/**
 * Compute the set of combining diacritic marks (U+0300–U+036F) that can still
 * be composed onto the last typed character to match at least one dictionary word or form.
 */
export function getAvailableDiacritics(
  index: IndexedWord[],
  rawQuery: string,
): Set<string> {
  const available = new Set<string>();
  if (index.length === 0 || !rawQuery || /\s$/.test(rawQuery)) return available;

  const query = rawQuery.trim().toLowerCase();
  const queryUnits = splitGreekUnits(query);
  if (queryUnits.length === 0) return available;

  const targetIdx = queryUnits.length - 1;
  const { marks: existingMarks } = decomposeGreekUnit(queryUnits[targetIdx]);

  const collectMarks = (wordUnits: string[]) => {
    const { marks } = decomposeGreekUnit(wordUnits[targetIdx]);
    for (const mark of marks) {
      if (!existingMarks.has(mark)) {
        available.add(mark);
      }
    }
  };

  for (const item of index) {
    if (matchesGreekPrefix(item.headwordUnits, queryUnits)) {
      collectMarks(item.headwordUnits);
    }
    for (const formUnits of item.formsUnits) {
      if (matchesGreekPrefix(formUnits, queryUnits)) {
        collectMarks(formUnits);
      }
    }
  }

  return available;
}

