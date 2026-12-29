import type { DictionaryWord } from '../data/loadDictionary';

const ARTICLES = new Set([
  'ὁ', 'ἡ', 'τό', 'τὸ', 'οἱ', 'αἱ', 'τά', 'τὰ',
  'τοῦ', 'τῆς', 'τῶν', 'τῷ', 'τῇ', 'τοῖς', 'ταῖς',
  'τόν', 'τὸν', 'τήν', 'τὴν', 'τούς', 'τοὺς', 'τάς', 'τὰς', 'ὦ',
]);

const GREEK_WORD_SOURCE = '[\\u0370-\\u03FF\\u1F00-\\u1FFF]+';
const ARTICLES_SORTED = [...ARTICLES].sort((a, b) => b.length - a.length);
const LEAD_RE = new RegExp(
  `^\\s*=\\s*(?:(?:${ARTICLES_SORTED.join('|')})\\s+)?`,
);
const BOLD_ITEM_RE = new RegExp(`^<b>\\s*(${GREEK_WORD_SOURCE})\\s*</b>`);
const PLAIN_ITEM_RE = new RegExp(`^(${GREEK_WORD_SOURCE})(?=$|[\\s,;:.])`);
const COMMA_SEP_RE = /^\s*,\s*/;

/**
 * Strip vowel-length marks (macron U+0304, breve U+0306) while preserving
 * polytonic accents and breathings so homographs like βιός vs βίος stay distinct.
 */
export function normalizeCrossRefKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0304\u0306]/g, '')
    .normalize('NFC')
    .trim();
}

/**
 * Extract Greek target headwords from a dictionary description that starts with '='.
 * Supports:
 *   - "= <b>τόξον</b>"
 *   - "= <b>Ἕως</b>, <b>Ἠώς</b>"
 *   - "= τὰ <b>δεύτερα</b>"
 *   - "= γῆ"
 */
export function extractCrossReferenceTargets(descriptionHtml?: string): string[] {
  if (!descriptionHtml) return [];
  const leadMatch = LEAD_RE.exec(descriptionHtml);
  if (!leadMatch) return [];

  let rest = descriptionHtml.slice(leadMatch[0].length);
  const targets: string[] = [];

  while (rest.length > 0) {
    const boldMatch = BOLD_ITEM_RE.exec(rest);
    if (boldMatch) {
      targets.push(boldMatch[1]);
      rest = rest.slice(boldMatch[0].length);
    } else if (targets.length === 0) {
      const plainMatch = PLAIN_ITEM_RE.exec(rest);
      if (!plainMatch) break;
      targets.push(plainMatch[1]);
      rest = rest.slice(plainMatch[0].length);
    } else {
      break;
    }

    const commaMatch = COMMA_SEP_RE.exec(rest);
    if (!commaMatch) break;
    rest = rest.slice(commaMatch[0].length);
  }

  return targets;
}

export type HeadwordLookup = Map<string, DictionaryWord[]>;

/**
 * Build a lookup table from normalized lowercase headword (length marks stripped)
 * to matching dictionary words.
 */
export function buildHeadwordLookup(words: DictionaryWord[]): HeadwordLookup {
  const lookup: HeadwordLookup = new Map();
  for (const word of words) {
    const key = normalizeCrossRefKey(word.headword).toLowerCase();
    const list = lookup.get(key);
    if (list) {
      list.push(word);
    } else {
      lookup.set(key, [word]);
    }
  }
  return lookup;
}

/**
 * Resolve cross-reference targets for a single sub-entry description.
 * Prefers exact-case matches when available, skips self-references and already
 * visited headwords to prevent cycles, and deduplicates results.
 */
export function resolveCrossReferences(
  descriptionHtml: string | undefined,
  sourceHeadword: string,
  lookup: HeadwordLookup,
  visited?: ReadonlySet<string>,
): DictionaryWord[] {
  const targets = extractCrossReferenceTargets(descriptionHtml);
  if (targets.length === 0) return [];

  const sourceKey = normalizeCrossRefKey(sourceHeadword).toLowerCase();
  const seen = new Set<string>(visited);
  seen.add(sourceKey);

  const resolved: DictionaryWord[] = [];

  for (const target of targets) {
    const exactKey = normalizeCrossRefKey(target);
    const lowerKey = exactKey.toLowerCase();
    if (seen.has(lowerKey)) continue;

    const candidates = lookup.get(lowerKey);
    if (!candidates || candidates.length === 0) continue;

    const exactMatches = candidates.filter(
      (w) => normalizeCrossRefKey(w.headword) === exactKey,
    );
    const chosen = exactMatches.length > 0 ? exactMatches : candidates;

    for (const word of chosen) {
      const wordKey = normalizeCrossRefKey(word.headword).toLowerCase();
      if (seen.has(wordKey)) continue;
      seen.add(wordKey);
      resolved.push(word);
    }
  }

  return resolved;
}
