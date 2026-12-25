import type { DictionaryWord } from '../data/loadDictionary';

export interface IndexedWord {
  word: DictionaryWord;
  headwordLower: string;
  plainLower: string;
  formsLower: string[];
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
    const plainSet = new Set<string>();

    for (const entry of word.entries) {
      if (!entry.grammar) continue;
      for (const form of extractGrammarForms(entry.grammar)) {
        const lower = form.toLowerCase();
        formSet.add(lower);
        plainSet.add(normalizeGreekPlain(lower));
      }
    }

    return {
      word,
      headwordLower: word.headword.toLowerCase(),
      plainLower: word.plain.toLowerCase(),
      formsLower: Array.from(formSet),
      formsPlainLower: Array.from(plainSet),
    };
  });
}

/**
 * 4-tier Greek prefix search:
 *   1. Exact base form (headword === query)
 *   2. Exact supplementary grammar form (form === query)
 *   3. Plain (accent-insensitive) prefix match on base form (exact plain first)
 *   4. Plain (accent-insensitive) prefix match on supplementary grammar forms (exact plain first)
 */
export function searchDictionary(
  index: IndexedWord[],
  rawQuery: string,
): DictionaryWord[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];

  const queryPlain = normalizeGreekPlain(query);
  if (!queryPlain) return [];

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

    if (item.plainLower === queryPlain) {
      tier3PlainBaseExact.push(item.word);
      continue;
    }

    if (item.plainLower.startsWith(queryPlain)) {
      tier3PlainBasePrefix.push(item.word);
      continue;
    }

    if (item.formsPlainLower.includes(queryPlain)) {
      tier4PlainFormExact.push(item.word);
      continue;
    }

    if (item.formsPlainLower.some((f) => f.startsWith(queryPlain))) {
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

  const queryPlain = normalizeGreekPlain(rawQuery);
  const nextIdx = queryPlain.length;

  for (const item of index) {
    if (
      item.plainLower.length > nextIdx &&
      item.plainLower.startsWith(queryPlain)
    ) {
      enabled.add(item.plainLower[nextIdx]);
    }
    for (const form of item.formsPlainLower) {
      if (form.length > nextIdx && form.startsWith(queryPlain)) {
        enabled.add(form[nextIdx]);
      }
    }
  }

  return enabled;
}

