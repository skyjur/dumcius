import type { DictionaryWord } from '../data/loadDictionary';

const ARTICLES = new Set([
  'ὁ', 'ἡ', 'τό', 'τὸ', 'οἱ', 'αἱ', 'τά', 'τὰ',
  'τοῦ', 'τῆς', 'τῶν', 'τῷ', 'τῇ', 'τοῖς', 'ταῖς',
  'τόν', 'τὸν', 'τήν', 'τὴν', 'τούς', 'τοὺς', 'τάς', 'τὰς', 'ὦ',
]);

const GREEK_WORD_SOURCE = '[\\u0370-\\u03FF\\u1F00-\\u1FFF]+';
const ARTICLES_SORTED = [...ARTICLES].sort((a, b) => b.length - a.length);
const OPTIONAL_TAGS = '(?:<(?:acronym|abbr)\\b[^>]*>[\\s\\S]*?</(?:acronym|abbr)>\\s*)*';
const OPTIONAL_ARTICLE = `(?:(?:${ARTICLES_SORTED.join('|')})\\s+)?`;
const REF_MARKER =
  '(?:=|' +
  '(?:<i>\\s*)?(?:<(?:acronym|abbr)\\b[^>]*>\\s*)?žr\\.(?:\\s*</(?:acronym|abbr)>)?(?:\\s*<\\/i>)?|' +
  '(?:<i>\\s*)?nuo(?:\\s*<\\/i>)?' +
  ')';

const LEAD_REF_RE = new RegExp(
  `^\\s*${OPTIONAL_TAGS}${REF_MARKER}\\s*${OPTIONAL_TAGS}${OPTIONAL_ARTICLE}`,
  'i',
);

const NUMBERED_REF_RE = new RegExp(
  `<span\\s+class="r[12]">\\s*\\d+[.)]\\s*<\\/span>\\s*${OPTIONAL_TAGS}${REF_MARKER}\\s*${OPTIONAL_TAGS}${OPTIONAL_ARTICLE}`,
  'gi',
);

const BOLD_ITEM_RE = new RegExp(`^<b>\\s*(${GREEK_WORD_SOURCE})\\s*</b>`);
const PLAIN_ITEM_RE = new RegExp(`^(${GREEK_WORD_SOURCE})(?=$|[\\s,;:.()–—])`);
const TARGET_SEP_RE = /^\s*(?:,\s*|(?:<i>\s*)?arba(?:\s*<\/i>)?\s+)/i;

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

function parseTargetList(rest: string): string[] {
  const targets: string[] = [];
  let cursor = rest;

  while (cursor.length > 0) {
    const boldMatch = BOLD_ITEM_RE.exec(cursor);
    if (boldMatch) {
      targets.push(boldMatch[1]);
      cursor = cursor.slice(boldMatch[0].length);
    } else {
      const plainMatch = PLAIN_ITEM_RE.exec(cursor);
      if (!plainMatch) break;
      targets.push(plainMatch[1]);
      cursor = cursor.slice(plainMatch[0].length);
    }

    const sepMatch = TARGET_SEP_RE.exec(cursor);
    if (!sepMatch) break;
    cursor = cursor.slice(sepMatch[0].length);
  }

  return targets;
}

/**
 * Extract Greek target headwords from a dictionary description cross-reference.
 * Supports:
 *   - "= <b>τόξον</b>", "= <b>Ἕως</b>, <b>Ἠώς</b>", "= τὰ <b>δεύτερα</b>", "= γῆ"
 *   - "žr. <b>εἴκω</b>", "<acronym title=\"žiūrėkite\">žr.</acronym> λέχω (guldyti, migdyti)"
 *   - "žr. <b>ἀγορά</b> <i>arba</i> <b>ἐκκλησία</b>"
 *   - "žr. <acronym title=\"su kontrakcija\">contr.</acronym> <b>εὔχρους</b>"
 *   - "nuo</i> ζώνη", "<acronym>comp.</acronym> nuo θεῖος"
 *   - numbered sub-senses such as "<span class=\"r1\">1.</span> = <b>αὔξησις</b>"
 *     or "<span class=\"r1\">2.</span> žr. <b>ἔκτοπος</b>"
 */
export function extractCrossReferenceTargets(descriptionHtml?: string): string[] {
  if (!descriptionHtml) return [];

  const targets: string[] = [];
  const seen = new Set<string>();
  const addTargets = (items: string[]) => {
    for (const item of items) {
      if (!seen.has(item)) {
        seen.add(item);
        targets.push(item);
      }
    }
  };

  const leadMatch = LEAD_REF_RE.exec(descriptionHtml);
  if (leadMatch) {
    addTargets(parseTargetList(descriptionHtml.slice(leadMatch[0].length)));
  }

  NUMBERED_REF_RE.lastIndex = 0;
  let numMatch: RegExpExecArray | null;
  while ((numMatch = NUMBERED_REF_RE.exec(descriptionHtml)) !== null) {
    addTargets(
      parseTargetList(descriptionHtml.slice(numMatch.index + numMatch[0].length)),
    );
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
