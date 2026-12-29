import type { DictionaryWord } from '../data/loadDictionary';

export interface IndexedWord {
  word: DictionaryWord;
  headwordLower: string;
  plainLower: string;
  headwordMarks: number[];
  formsLower: string[];
  formsPlainLower: string[];
  formsMarks: number[][];
}

export interface TrieNode {
  children: Map<string, TrieNode>;
  charMarksMask: number;
  headwordItemIds: number[];
  formRefsFlat: number[];
}

export type PrecompiledItem = [
  string,
  number[],
  string[],
  string[],
  number[][],
];

export type PrecompiledTrieNode = [
  number,
  number[],
  number[],
  Record<string, PrecompiledTrieNode>,
];

export interface PrecompiledSearchIndex {
  items: PrecompiledItem[];
  trie: PrecompiledTrieNode;
}

export interface SearchIndex {
  items: IndexedWord[];
  root: TrieNode;
}

const ARTICLES = new Set([
  'ὁ', 'ἡ', 'τό', 'τὸ', 'οἱ', 'αἱ', 'τά', 'τὰ',
  'τοῦ', 'τῆς', 'τῶν', 'τῷ', 'τῇ', 'τοῖς', 'ταῖς',
  'τόν', 'τὸν', 'τήν', 'τὴν', 'τούς', 'τοὺς', 'τάς', 'τὰς', 'ὦ',
]);

const MARK_TO_BIT: Record<string, number> = {
  '\u0313': 1 << 0,
  '\u0314': 1 << 1,
  '\u0301': 1 << 2,
  '\u0300': 1 << 3,
  '\u0342': 1 << 4,
  '\u0345': 1 << 5,
  '\u0308': 1 << 6,
};

const BIT_TO_MARK: [number, string][] = [
  [1 << 0, '\u0313'],
  [1 << 1, '\u0314'],
  [1 << 2, '\u0301'],
  [1 << 3, '\u0300'],
  [1 << 4, '\u0342'],
  [1 << 5, '\u0345'],
  [1 << 6, '\u0308'],
];

function createTrieNode(): TrieNode {
  return {
    children: new Map(),
    charMarksMask: 0,
    headwordItemIds: [],
    formRefsFlat: [],
  };
}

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
 * Compute per-character plain string and diacritic bitmask array in a single NFD pass.
 */
function parsePlainAndMarks(textLower: string): {
  plain: string;
  marks: number[];
} {
  const nfd = textLower.normalize('NFD');
  let plain = '';
  const marks: number[] = [];

  for (let i = 0; i < nfd.length; i++) {
    const ch = nfd[i];
    const code = ch.charCodeAt(0);
    if (code >= 0x0300 && code <= 0x036f) {
      if (marks.length > 0) {
        marks[marks.length - 1] |= MARK_TO_BIT[ch] ?? 0;
      }
    } else {
      plain += ch;
      marks.push(0);
    }
  }

  return { plain, marks };
}

function matchesMarksPrefix(
  wordMarks: number[],
  queryMarks: number[],
): boolean {
  if (wordMarks.length < queryMarks.length) return false;
  for (let i = 0; i < queryMarks.length; i++) {
    const qm = queryMarks[i];
    if (qm !== 0 && (wordMarks[i] & qm) !== qm) {
      return false;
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

export function buildSearchIndex(words: DictionaryWord[]): SearchIndex {
  const root = createTrieNode();
  const items: IndexedWord[] = new Array(words.length);
  const hasPrecomputedForms = words.some((w) => Array.isArray(w.forms));

  for (let itemId = 0; itemId < words.length; itemId++) {
    const word = words[itemId];
    const headwordLower = word.headword.toLowerCase();
    const { plain: parsedPlain, marks: headwordMarks } =
      parsePlainAndMarks(headwordLower);
    const plainLower = word.plain ? word.plain.toLowerCase() : parsedPlain;

    const formSet = new Set<string>();
    const formsLower: string[] = [];
    const formsPlainLower: string[] = [];
    const formsMarks: number[][] = [];

    const rawForms = hasPrecomputedForms
      ? (word.forms ?? [])
      : word.entries.flatMap((entry) =>
          entry.grammar ? extractGrammarForms(entry.grammar) : [],
        );

    for (const form of rawForms) {
      const lower = form.toLowerCase();
      if (!formSet.has(lower)) {
        formSet.add(lower);
        const parsedForm = parsePlainAndMarks(lower);
        formsLower.push(lower);
        formsPlainLower.push(parsedForm.plain);
        formsMarks.push(parsedForm.marks);
      }
    }

    items[itemId] = {
      word,
      headwordLower,
      plainLower,
      headwordMarks,
      formsLower,
      formsPlainLower,
      formsMarks,
    };

    // Insert headword into Trie
    let node = root;
    for (let i = 0; i < plainLower.length; i++) {
      const ch = plainLower[i];
      let child = node.children.get(ch);
      if (!child) {
        child = createTrieNode();
        node.children.set(ch, child);
      }
      node = child;
      node.charMarksMask |= headwordMarks[i] ?? 0;
      node.headwordItemIds.push(itemId);
    }

    // Insert grammar forms into Trie
    for (let formIdx = 0; formIdx < formsPlainLower.length; formIdx++) {
      const formPlain = formsPlainLower[formIdx];
      const formMarks = formsMarks[formIdx];
      let fNode = root;
      for (let i = 0; i < formPlain.length; i++) {
        const ch = formPlain[i];
        let child = fNode.children.get(ch);
        if (!child) {
          child = createTrieNode();
          fNode.children.set(ch, child);
        }
        fNode = child;
        fNode.charMarksMask |= formMarks[i] ?? 0;
        fNode.formRefsFlat.push(itemId, formIdx);
      }
    }
  }

  return { items, root };
}

function hydrateTrieNode(raw: PrecompiledTrieNode): TrieNode {
  const children = new Map<string, TrieNode>();
  const rawChildren = raw[3];
  for (const ch of Object.keys(rawChildren)) {
    children.set(ch, hydrateTrieNode(rawChildren[ch]));
  }
  return {
    charMarksMask: raw[0],
    headwordItemIds: raw[1],
    formRefsFlat: raw[2],
    children,
  };
}

/**
 * Hydrate a precompiled search index generated by pipelines/build_search_index.py
 * with zero runtime regex parsing or NFD normalization.
 */
export function hydrateSearchIndex(
  words: DictionaryWord[],
  precompiled: PrecompiledSearchIndex,
): SearchIndex {
  const items: IndexedWord[] = new Array(words.length);
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const [plainLower, headwordMarks, formsLower, formsPlainLower, formsMarks] =
      precompiled.items[i];
    items[i] = {
      word,
      headwordLower: word.headword.toLowerCase(),
      plainLower,
      headwordMarks,
      formsLower,
      formsPlainLower,
      formsMarks,
    };
  }
  return {
    items,
    root: hydrateTrieNode(precompiled.trie),
  };
}

function findTrieNode(root: TrieNode, plainPrefix: string): TrieNode | null {
  let node: TrieNode | undefined = root;
  for (let i = 0; i < plainPrefix.length; i++) {
    node = node.children.get(plainPrefix[i]);
    if (!node) return null;
  }
  return node;
}

/**
 * Ranked Greek prefix search:
 *   1. Exact base form (headword === query)
 *   2. Exact supplementary grammar form (form === query)
 *   3. Exact plain base form (plain headword === queryPlain)
 *   4. Exact plain supplementary grammar form (plain form === queryPlain)
 *   5. Prefix match on base form
 *   6. Prefix match on supplementary grammar forms
 */
export function searchDictionary(
  index: SearchIndex,
  rawQuery: string,
): DictionaryWord[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query || index.items.length === 0) return [];

  const { plain: queryPlain, marks: queryMarks } = parsePlainAndMarks(query);
  if (!queryPlain) return [];

  const node = findTrieNode(index.root, queryPlain);
  if (!node) return [];

  let hasQueryDiacritics = false;
  for (let i = 0; i < queryMarks.length; i++) {
    if (queryMarks[i] !== 0) {
      hasQueryDiacritics = true;
      break;
    }
  }

  const tier1ExactBase: DictionaryWord[] = [];
  const tier2ExactForm: DictionaryWord[] = [];
  const tier3PlainBaseExact: DictionaryWord[] = [];
  const tier3PlainBasePrefix: DictionaryWord[] = [];
  const tier4PlainFormExact: DictionaryWord[] = [];
  const tier4PlainFormPrefix: DictionaryWord[] = [];

  const matchedItemIds = new Set<number>();

  for (const itemId of node.headwordItemIds) {
    const item = index.items[itemId];
    if (item.headwordLower === query) {
      tier1ExactBase.push(item.word);
      matchedItemIds.add(itemId);
      continue;
    }

    if (
      !hasQueryDiacritics ||
      matchesMarksPrefix(item.headwordMarks, queryMarks)
    ) {
      if (item.plainLower === queryPlain) {
        tier3PlainBaseExact.push(item.word);
      } else {
        tier3PlainBasePrefix.push(item.word);
      }
      matchedItemIds.add(itemId);
    }
  }

  const formMatchedItemIds = new Set<number>();
  for (let r = 0; r < node.formRefsFlat.length; r += 2) {
    const itemId = node.formRefsFlat[r];
    const formIdx = node.formRefsFlat[r + 1];
    if (matchedItemIds.has(itemId) || formMatchedItemIds.has(itemId)) continue;
    const item = index.items[itemId];

    if (item.formsLower[formIdx] === query) {
      tier2ExactForm.push(item.word);
      formMatchedItemIds.add(itemId);
      continue;
    }

    if (
      !hasQueryDiacritics ||
      matchesMarksPrefix(item.formsMarks[formIdx], queryMarks)
    ) {
      if (item.formsPlainLower[formIdx] === queryPlain) {
        tier4PlainFormExact.push(item.word);
      } else {
        tier4PlainFormPrefix.push(item.word);
      }
      formMatchedItemIds.add(itemId);
    }
  }

  return [
    ...tier1ExactBase,
    ...tier2ExactForm,
    ...tier3PlainBaseExact,
    ...tier4PlainFormExact,
    ...tier3PlainBasePrefix,
    ...tier4PlainFormPrefix,
  ];
}

/**
 * Compute the set of next Greek letters (lowercase, unaccented) that yield
 * at least one dictionary match when appended to the current query.
 */
export function getAvailableNextLetters(
  index: SearchIndex,
  rawQuery: string,
): Set<string> {
  const enabled = new Set<string>();
  if (index.items.length === 0) return enabled;

  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    for (const ch of index.root.children.keys()) {
      enabled.add(ch);
    }
    return enabled;
  }

  const { plain: queryPlain, marks: queryMarks } = parsePlainAndMarks(query);
  const node = findTrieNode(index.root, queryPlain);
  if (!node) return enabled;

  let hasQueryDiacritics = false;
  for (let i = 0; i < queryMarks.length; i++) {
    if (queryMarks[i] !== 0) {
      hasQueryDiacritics = true;
      break;
    }
  }

  // Fast O(1) path when query has no diacritics
  if (!hasQueryDiacritics) {
    for (const ch of node.children.keys()) {
      enabled.add(ch);
    }
    return enabled;
  }

  const nextIdx = queryPlain.length;
  for (const itemId of node.headwordItemIds) {
    const item = index.items[itemId];
    if (
      item.plainLower.length > nextIdx &&
      matchesMarksPrefix(item.headwordMarks, queryMarks)
    ) {
      enabled.add(item.plainLower[nextIdx]);
    }
  }
  for (let r = 0; r < node.formRefsFlat.length; r += 2) {
    const itemId = node.formRefsFlat[r];
    const formIdx = node.formRefsFlat[r + 1];
    const item = index.items[itemId];
    const formPlain = item.formsPlainLower[formIdx];
    if (
      formPlain.length > nextIdx &&
      matchesMarksPrefix(item.formsMarks[formIdx], queryMarks)
    ) {
      enabled.add(formPlain[nextIdx]);
    }
  }

  return enabled;
}

/**
 * Compute the set of combining diacritic marks (U+0300–U+036F) that can still
 * be composed onto the last typed character to match at least one dictionary word or form.
 */
export function getAvailableDiacritics(
  index: SearchIndex,
  rawQuery: string,
): Set<string> {
  const available = new Set<string>();
  if (index.items.length === 0 || !rawQuery || /\s$/.test(rawQuery)) {
    return available;
  }

  const query = rawQuery.trim().toLowerCase();
  if (!query) return available;

  const { plain: queryPlain, marks: queryMarks } = parsePlainAndMarks(query);
  if (queryPlain.length === 0) return available;

  const node = findTrieNode(index.root, queryPlain);
  if (!node) return available;

  let hasQueryDiacritics = false;
  for (let i = 0; i < queryMarks.length; i++) {
    if (queryMarks[i] !== 0) {
      hasQueryDiacritics = true;
      break;
    }
  }

  const targetIdx = queryPlain.length - 1;
  const existingMask = queryMarks[targetIdx] ?? 0;

  let availableMask = 0;
  if (!hasQueryDiacritics) {
    // Fast O(1) path when query has no diacritics
    availableMask = node.charMarksMask;
  } else {
    for (const itemId of node.headwordItemIds) {
      const item = index.items[itemId];
      if (matchesMarksPrefix(item.headwordMarks, queryMarks)) {
        availableMask |= item.headwordMarks[targetIdx] & ~existingMask;
      }
    }
    for (let r = 0; r < node.formRefsFlat.length; r += 2) {
      const itemId = node.formRefsFlat[r];
      const formIdx = node.formRefsFlat[r + 1];
      const item = index.items[itemId];
      const formMarks = item.formsMarks[formIdx];
      if (matchesMarksPrefix(formMarks, queryMarks)) {
        availableMask |= formMarks[targetIdx] & ~existingMask;
      }
    }
  }

  for (const [bit, mark] of BIT_TO_MARK) {
    if ((availableMask & bit) !== 0) {
      available.add(mark);
    }
  }

  return available;
}

