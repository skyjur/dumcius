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

/**
 * Per-character prefix match:
 *   - Plain query character matches any diacritic variant of the same base letter.
 *   - Diacritic query character matches only that exact character.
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
    const qPlain = normalizeGreekPlain(qUnit);
    if (qUnit !== qPlain) return false;
    if (normalizeGreekPlain(wUnit) !== qPlain) return false;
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
 * Compute available diacritic narrowing options for the last typed plain letter
 * based on dictionary headwords and grammar forms matching the current prefix.
 */
export function getAvailableDiacriticVariants(
  index: IndexedWord[],
  rawQuery: string,
): string[] {
  if (index.length === 0 || !rawQuery || /\s$/.test(rawQuery)) return [];

  const query = rawQuery.trim().toLowerCase();
  const queryUnits = splitGreekUnits(query);
  if (queryUnits.length === 0) return [];

  const lastUnit = queryUnits[queryUnits.length - 1];
  const lastPlain = normalizeGreekPlain(lastUnit);
  if (!lastPlain || lastUnit !== lastPlain) return [];

  const targetIdx = queryUnits.length - 1;
  const variants = new Set<string>();

  for (const item of index) {
    if (matchesGreekPrefix(item.headwordUnits, queryUnits)) {
      const candidate = item.headwordUnits[targetIdx];
      if (candidate && candidate !== lastPlain) {
        variants.add(candidate);
      }
    }
    for (const formUnits of item.formsUnits) {
      if (matchesGreekPrefix(formUnits, queryUnits)) {
        const candidate = formUnits[targetIdx];
        if (candidate && candidate !== lastPlain) {
          variants.add(candidate);
        }
      }
    }
  }

  return Array.from(variants).sort((a, b) => a.localeCompare(b, 'el'));
}

