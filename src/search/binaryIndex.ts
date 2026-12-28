import type { DictionaryWord } from '../data/loadDictionary';

const LITTLE_ENDIAN = true;
const HEADER_BYTES = 88;
const WORD_HEADER_BYTES = 3; // keyLen(u8) + analysisCount(u16)
const ANALYSIS_BYTES = 9;    // articleId(u16) + grammarId(u16) + source(u8) + flags(u8) + breath(u8) + accent(u8) + iota(u8)
const GRAMMAR_BYTES = 14;    // 2 x u16 + 10 x u8
const MAGIC = 'DMIX';
const SUPPORTED_VERSION = 1;

export const sourceBits = Object.freeze({
  ekalba: 1 << 0,
  wiktextract: 1 << 1,
  morpheus: 1 << 2,
  unimorph: 1 << 3,
  corpus: 1 << 4,
});

export const analysisFlags = Object.freeze({
  headword: 1 << 0,
  derived: 1 << 1,
  external: 1 << 2,
  alias: 1 << 3,
  overflow: 1 << 4,
});

const SOURCE_MASK_ALL = 0b11111;
const FLAG_MASK_ALL = 0b11111;

const SMOOTH_BREATH = '\u0313';
const ROUGH_BREATH = '\u0314';
const ACUTE = '\u0301';
const GRAVE = '\u0300';
const CIRCUMFLEX = '\u0342';
const IOTA_SUB = '\u0345';

const GREEK_LETTERS = [
  'α', 'β', 'γ', 'δ', 'ε', 'ζ', 'η', 'θ', 'ι', 'κ', 'λ', 'μ',
  'ν', 'ξ', 'ο', 'π', 'ρ', 'σ', 'ς', 'τ', 'υ', 'φ', 'χ', 'ψ', 'ω',
];

const POS_VOCAB = [
  'NOUN', 'PROPN', 'VERB', 'AUX', 'PARTICIPLE', 'ADJ', 'ADV', 'PRON',
  'NUM', 'ADP', 'CONJ', 'CCONJ', 'SCONJ', 'INTJ', 'PART', 'DET',
] as const;

export const grammarVocabulary = {
  pos: POS_VOCAB,
  surface_pos: POS_VOCAB,
  case: ['nominative', 'genitive', 'dative', 'accusative', 'vocative'] as const,
  number: ['singular', 'dual', 'plural'] as const,
  gender: ['masculine', 'feminine', 'neuter'] as const,
  person: ['1', '2', '3'] as const,
  tense: ['present', 'imperfect', 'future', 'aorist', 'perfect', 'pluperfect', 'future_perfect'] as const,
  mood: ['indicative', 'subjunctive', 'optative', 'imperative'] as const,
  voice: ['active', 'middle', 'passive', 'mediopassive'] as const,
  verb_form: ['finite', 'infinitive', 'participle', 'verbal_adjective'] as const,
  degree: ['positive', 'comparative', 'superlative'] as const,
  dialect: ['attic', 'ionic', 'doric', 'aeolic', 'epic', 'koine'] as const,
};

export type GrammarField = keyof typeof grammarVocabulary;
export type GrammarMasks = Record<GrammarField, number>;
export type GrammarFeatures = Record<GrammarField, string[]>;

export interface BinaryHeader {
  readonly version: number;
  readonly headerSize: number;
  readonly fileSize: number;
  readonly articleCount: number;
  readonly wordCount: number;
  readonly analysisCount: number;
  readonly grammarCount: number;
  readonly checkpointStride: number;
  readonly checkpointCount: number;
  readonly checkpointOffset: number;
  readonly wordsOffset: number;
  readonly grammarOffset: number;
  readonly articleIdentity: string;
}

export interface BinaryWord {
  readonly word: string;
  readonly offset: number;
  readonly analysisCount: number;
}

export interface BinaryAnalysis {
  readonly articleId: number;
  readonly grammarId: number;
  readonly sourceMask: number;
  readonly flags: number;
  readonly breath: number;
  readonly accent: number;
  readonly iota: number;
}

export interface QueryDiacritics {
  plain: string;
  breath: number;
  accent: number;
  iota: number;
  overflow: boolean;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

function fail(message: string): never {
  throw new Error(`Invalid DMIX binary index: ${message}`);
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

function startsWithBytes(haystack: Uint8Array, prefix: Uint8Array): boolean {
  if (haystack.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (haystack[i] !== prefix[i]) return false;
  }
  return true;
}

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function checkId(id: number, count: number, name: string): void {
  if (!Number.isInteger(id) || id < 0 || id >= count) {
    fail(`invalid ${name} ID ${id}`);
  }
}

function readHeader(data: DataView, bytes: Uint8Array): BinaryHeader {
  if (bytes.byteLength < HEADER_BYTES) fail('buffer shorter than header');
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== MAGIC) fail(`unexpected magic ${magic}`);
  const version = data.getUint16(4, LITTLE_ENDIAN);
  if (version !== SUPPORTED_VERSION) fail(`unsupported version ${version}`);
  const headerSize = data.getUint16(6, LITTLE_ENDIAN);
  if (headerSize !== HEADER_BYTES) fail(`unexpected header size ${headerSize}`);

  const fileSize = data.getUint32(8, LITTLE_ENDIAN);
  if (fileSize !== bytes.byteLength) {
    fail(`file size mismatch (header ${fileSize}, actual ${bytes.byteLength})`);
  }

  const articleCount = data.getUint32(12, LITTLE_ENDIAN);
  const wordCount = data.getUint32(16, LITTLE_ENDIAN);
  const analysisCount = data.getUint32(20, LITTLE_ENDIAN);
  const grammarCount = data.getUint32(24, LITTLE_ENDIAN);
  const checkpointStride = data.getUint32(28, LITTLE_ENDIAN);
  const checkpointCount = data.getUint32(32, LITTLE_ENDIAN);
  const checkpointOffset = data.getUint32(36, LITTLE_ENDIAN);
  const wordsOffset = data.getUint32(40, LITTLE_ENDIAN);
  const grammarOffset = data.getUint32(44, LITTLE_ENDIAN);
  const articleIdentity = toHex(bytes.subarray(48, 80));

  if (checkpointStride === 0) fail('checkpoint stride must be positive');
  const expectedCheckpoints = wordCount === 0 ? 0 : Math.ceil(wordCount / checkpointStride);
  if (checkpointCount !== expectedCheckpoints) fail('checkpoint count mismatch');
  if (checkpointOffset !== HEADER_BYTES) fail('unexpected checkpoint offset');
  if (wordsOffset !== checkpointOffset + checkpointCount * 4) fail('unexpected words offset');
  if (grammarOffset < wordsOffset || grammarOffset > fileSize) fail('grammar offset out of bounds');
  if (grammarCount === 0 || grammarOffset + grammarCount * GRAMMAR_BYTES !== fileSize) {
    fail('grammar table size mismatch');
  }
  if (articleCount > 65536) fail('article count exceeds uint16 range');

  return {
    version,
    headerSize,
    fileSize,
    articleCount,
    wordCount,
    analysisCount,
    grammarCount,
    checkpointStride,
    checkpointCount,
    checkpointOffset,
    wordsOffset,
    grammarOffset,
    articleIdentity,
  };
}

/**
 * Extract normalized plain Greek string and the 3 uint8 diacritic slots
 * (breath, accent, iota) from a query or word string.
 * Each u8 uses 0 = absent and 1..31 = 1-based base character position.
 */
export function encodeQueryDiacritics(text: string): QueryDiacritics {
  const nfd = text.trim().toLowerCase().normalize('NFD');
  let plain = '';
  let plainLen = 0;
  let breath = 0;
  let accent = 0;
  let iota = 0;
  let overflow = false;

  for (let i = 0; i < nfd.length; i++) {
    const ch = nfd[i];
    const code = ch.charCodeAt(0);
    if (code >= 0x0300 && code <= 0x036f) {
      if (plainLen === 0) continue;
      if (ch === SMOOTH_BREATH || ch === ROUGH_BREATH) {
        if (plainLen > 31 || breath !== 0) overflow = true;
        else breath = plainLen | ((ch === ROUGH_BREATH ? 1 : 0) << 5);
      } else if (ch === ACUTE || ch === GRAVE || ch === CIRCUMFLEX) {
        if (plainLen > 31 || accent !== 0) overflow = true;
        else {
          const type = ch === CIRCUMFLEX ? 2 : ch === GRAVE ? 1 : 0;
          accent = plainLen | (type << 5);
        }
      } else if (ch === IOTA_SUB) {
        if (plainLen > 31 || iota !== 0) overflow = true;
        else iota = plainLen;
      }
    } else {
      plain += ch;
      plainLen++;
    }
  }

  return {
    plain: plain.normalize('NFC'),
    breath,
    accent,
    iota,
    overflow,
  };
}

/**
 * Reconstruct a polytonic Greek display string from its plain base key and
 * 3 uint8 diacritic bytes (omits diaeresis, which is not indexed).
 */
export function reconstructDiacritics(
  plain: string,
  breath: number,
  accent: number,
  iota: number,
): string {
  if (breath === 0 && accent === 0 && iota === 0) return plain;
  const chars = Array.from(plain);
  const marks: string[][] = chars.map(() => []);

  if (breath !== 0) {
    const idx = (breath & 0x1f) - 1;
    if (idx >= 0 && idx < marks.length) {
      marks[idx].push((breath >> 5) === 1 ? ROUGH_BREATH : SMOOTH_BREATH);
    }
  }
  if (accent !== 0) {
    const idx = (accent & 0x1f) - 1;
    if (idx >= 0 && idx < marks.length) {
      const t = accent >> 5;
      marks[idx].push(t === 2 ? CIRCUMFLEX : t === 1 ? GRAVE : ACUTE);
    }
  }
  if (iota !== 0) {
    const idx = (iota & 0x1f) - 1;
    if (idx >= 0 && idx < marks.length) {
      marks[idx].push(IOTA_SUB);
    }
  }

  let out = '';
  for (let i = 0; i < chars.length; i++) {
    out += chars[i] + marks[i].join('');
  }
  return out.normalize('NFC');
}

export function decodeGrammar(masks: GrammarMasks): GrammarFeatures {
  const features = {} as GrammarFeatures;
  for (const key of Object.keys(grammarVocabulary) as GrammarField[]) {
    features[key] = grammarVocabulary[key].filter(
      (_, bit) => (masks[key] & (1 << bit)) !== 0,
    );
  }
  return features;
}

/**
 * Open an immutable zero-copy view over a DMIX v1 binary index buffer.
 */
export function openBinaryIndex(
  buffer: ArrayBuffer | Uint8Array,
  expectedArticleIdentity?: string,
) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header = Object.freeze(readHeader(data, bytes));

  if (
    expectedArticleIdentity !== undefined &&
    header.articleIdentity !== expectedArticleIdentity.toLowerCase()
  ) {
    fail('dictionary article identity mismatch');
  }

  function recordAt(offset: number) {
    if (
      !Number.isInteger(offset) ||
      offset < header.wordsOffset ||
      offset + WORD_HEADER_BYTES > header.grammarOffset
    ) {
      fail(`word offset out of bounds: ${offset}`);
    }
    const length = data.getUint8(offset);
    const analysisCount = data.getUint16(offset + 1, LITTLE_ENDIAN);
    const start = offset + WORD_HEADER_BYTES;
    const analysisOffset = start + length;
    const next = analysisOffset + analysisCount * ANALYSIS_BYTES;
    if (!length || !analysisCount || next > header.grammarOffset) {
      fail('invalid word record');
    }
    return {
      offset,
      key: bytes.subarray(start, analysisOffset),
      analysisCount,
      analysisOffset,
      next,
    };
  }

  function checkpoint(ordinal: number) {
    checkId(ordinal, header.checkpointCount, 'checkpoint');
    return recordAt(
      data.getUint32(header.checkpointOffset + ordinal * 4, LITTLE_ENDIAN),
    );
  }

  function firstCandidateOffset(key: Uint8Array): number {
    let low = 0;
    let high = header.checkpointCount;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (compareBytes(checkpoint(mid).key, key) <= 0) low = mid + 1;
      else high = mid;
    }
    return checkpoint(Math.max(0, low - 1)).offset;
  }

  function asWord(record: ReturnType<typeof recordAt>): BinaryWord {
    return {
      word: textDecoder.decode(record.key),
      offset: record.offset,
      analysisCount: record.analysisCount,
    };
  }

  /** Fast existence check for a plain UTF-8 prefix (used by smart keyboard). */
  function hasPrefix(queryPlain: string): boolean {
    if (!queryPlain || header.wordCount === 0) return false;
    const key = textEncoder.encode(queryPlain);
    let offset = firstCandidateOffset(key);
    while (offset < header.grammarOffset) {
      const record = recordAt(offset);
      offset = record.next;
      if (compareBytes(record.key, key) < 0) continue;
      return startsWithBytes(record.key, key);
    }
    return false;
  }

  /** Yield all matching plain word records in strictly sorted UTF-8 order. */
  function* prefix(queryPlain: string): IterableIterator<BinaryWord> {
    if (!queryPlain || header.wordCount === 0) return;
    const key = textEncoder.encode(queryPlain);
    let offset = firstCandidateOffset(key);
    while (offset < header.grammarOffset) {
      const record = recordAt(offset);
      offset = record.next;
      if (compareBytes(record.key, key) < 0) continue;
      if (!startsWithBytes(record.key, key)) return;
      yield asWord(record);
    }
  }

  function exact(queryPlain: string): BinaryWord | undefined {
    const next = prefix(queryPlain).next();
    if (next.done) return undefined;
    return next.value.word === queryPlain ? next.value : undefined;
  }

  function analysisAt(word: BinaryWord, ordinal: number): BinaryAnalysis {
    const record = recordAt(word.offset);
    checkId(ordinal, record.analysisCount, 'analysis ordinal');
    const offset = record.analysisOffset + ordinal * ANALYSIS_BYTES;
    const analysis: BinaryAnalysis = {
      articleId: data.getUint16(offset, LITTLE_ENDIAN),
      grammarId: data.getUint16(offset + 2, LITTLE_ENDIAN),
      sourceMask: data.getUint8(offset + 4),
      flags: data.getUint8(offset + 5),
      breath: data.getUint8(offset + 6),
      accent: data.getUint8(offset + 7),
      iota: data.getUint8(offset + 8),
    };
    checkId(analysis.articleId, header.articleCount, 'article');
    checkId(analysis.grammarId, header.grammarCount, 'grammar');
    if (analysis.sourceMask & ~SOURCE_MASK_ALL) fail('unknown source bits');
    if (analysis.flags & ~FLAG_MASK_ALL) fail('unknown flag bits');
    return analysis;
  }

  function* analyses(word: BinaryWord): IterableIterator<BinaryAnalysis> {
    const record = recordAt(word.offset);
    const count = record.analysisCount;
    for (let i = 0; i < count; i++) {
      const offset = record.analysisOffset + i * ANALYSIS_BYTES;
      yield {
        articleId: data.getUint16(offset, LITTLE_ENDIAN),
        grammarId: data.getUint16(offset + 2, LITTLE_ENDIAN),
        sourceMask: data.getUint8(offset + 4),
        flags: data.getUint8(offset + 5),
        breath: data.getUint8(offset + 6),
        accent: data.getUint8(offset + 7),
        iota: data.getUint8(offset + 8),
      };
    }
  }

  function grammarAt(id: number): GrammarMasks {
    checkId(id, header.grammarCount, 'grammar');
    let offset = header.grammarOffset + id * GRAMMAR_BYTES;
    const masks = {} as GrammarMasks;
    for (const key of Object.keys(grammarVocabulary) as GrammarField[]) {
      const wide = key === 'pos' || key === 'surface_pos';
      masks[key] = wide
        ? data.getUint16(offset, LITTLE_ENDIAN)
        : data.getUint8(offset);
      offset += wide ? 2 : 1;
      if (masks[key] >= 2 ** grammarVocabulary[key].length) {
        fail(`unknown ${key} bits`);
      }
    }
    return masks;
  }

  /** Explicit full-file verification for tests and build checks. */
  function validate(): void {
    let count = 0;
    let postingCount = 0;
    let offset = header.wordsOffset;
    let previous = new Uint8Array(0);
    while (offset < header.grammarOffset) {
      const record = recordAt(offset);
      if (compareBytes(previous, record.key) >= 0) {
        fail('word keys must be unique and strictly sorted by UTF-8 bytes');
      }
      if (
        count % header.checkpointStride === 0 &&
        checkpoint(count / header.checkpointStride).offset !== offset
      ) {
        fail('checkpoint does not match word ordinal');
      }
      const word = asWord(record);
      for (let i = 0; i < record.analysisCount; i++) {
        const a = analysisAt(word, i);
        if (a.breath & 0xc0) fail('reserved breath bits set');
        if ((a.accent & 0x80) || (a.accent >> 5) === 3) fail('reserved accent bits set');
        if (a.iota & 0xe0) fail('reserved iota bits set');
        postingCount++;
      }
      count++;
      previous = record.key;
      offset = record.next;
    }
    if (count !== header.wordCount || postingCount !== header.analysisCount) {
      fail('word or analysis count mismatch');
    }
    for (let id = 0; id < header.grammarCount; id++) grammarAt(id);
  }

  return {
    header,
    hasPrefix,
    prefix,
    exact,
    analysisAt,
    analyses,
    grammarAt,
    validate,
  };
}

export type BinaryIndex = ReturnType<typeof openBinaryIndex>;

export interface BinarySearchIndex {
  readonly kind: 'binary';
  readonly words: DictionaryWord[];
  readonly binary: BinaryIndex;
}

function queryMatchesString(text: string, queryNormNfd: string): boolean {
  const nfd = text.trim().toLowerCase().normalize('NFD');
  const tUnits = nfd.match(/[\s\S][\u0300-\u036f]*/g) ?? [];
  const qUnits = queryNormNfd.match(/[\s\S][\u0300-\u036f]*/g) ?? [];
  if (tUnits.length < qUnits.length) return false;
  for (let i = 0; i < qUnits.length; i++) {
    const qBase = qUnits[i][0];
    const tBase = tUnits[i][0];
    if (qBase !== tBase) return false;
    for (let m = 1; m < qUnits[i].length; m++) {
      const mark = qUnits[i][m];
      if (mark === '\u0308') continue;
      if (!tUnits[i].includes(mark)) return false;
    }
  }
  return true;
}

function matchesOverflow(
  word: DictionaryWord,
  flags: number,
  queryNormNfd: string,
): boolean {
  if (flags & analysisFlags.headword) {
    return queryMatchesString(word.headword, queryNormNfd);
  }
  if (word.forms) {
    for (const form of word.forms) {
      if (queryMatchesString(form, queryNormNfd)) return true;
    }
  }
  return false;
}

function exactMatchesQuery(
  word: DictionaryWord,
  posting: BinaryAnalysis,
  q: QueryDiacritics,
  rawQueryLower: string,
  plainMatchesExact: boolean,
): boolean {
  if (!plainMatchesExact) return false;
  if (posting.flags & analysisFlags.headword) {
    return word.headword.toLowerCase() === rawQueryLower;
  }
  if (q.overflow || (posting.flags & analysisFlags.overflow)) {
    if (word.forms) {
      return word.forms.some((f) => f.toLowerCase() === rawQueryLower);
    }
    return false;
  }
  return (
    posting.breath === q.breath &&
    posting.accent === q.accent &&
    posting.iota === q.iota
  );
}

/**
 * 4-tier Greek prefix search directly over the DMIX v1 binary index.
 *   1. Exact base form (headword === query)
 *   2. Exact supplementary form (form === query)
 *   3. Plain/diacritic prefix match on base form (exact plain first)
 *   4. Plain/diacritic prefix match on supplementary forms (exact plain first)
 */
export function searchBinaryIndex(
  index: BinarySearchIndex,
  rawQuery: string,
): DictionaryWord[] {
  const queryLower = rawQuery.trim().toLowerCase();
  if (!queryLower || index.words.length === 0) return [];

  const q = encodeQueryDiacritics(queryLower);
  if (!q.plain) return [];

  const hasDiacritics = q.breath !== 0 || q.accent !== 0 || q.iota !== 0 || q.overflow;
  const queryNfd = hasDiacritics ? queryLower.normalize('NFD') : '';

  const tier1ExactBase: DictionaryWord[] = [];
  const tier2ExactForm: { id: number; word: DictionaryWord }[] = [];
  const tier3PlainBaseExact: DictionaryWord[] = [];
  const tier3PlainBasePrefix: DictionaryWord[] = [];
  const tier4PlainFormExact: { id: number; word: DictionaryWord }[] = [];
  const tier4PlainFormPrefix: { id: number; word: DictionaryWord }[] = [];

  const baseMatchedIds = new Set<number>();
  const formMatchedIds = new Set<number>();

  for (const wordRec of index.binary.prefix(q.plain)) {
    const plainExact = wordRec.word === q.plain;

    for (const posting of index.binary.analyses(wordRec)) {
      const id = posting.articleId;
      const isHeadword = (posting.flags & analysisFlags.headword) !== 0;

      if (!isHeadword && (baseMatchedIds.has(id) || formMatchedIds.has(id))) {
        continue;
      }
      if (isHeadword && baseMatchedIds.has(id)) {
        continue;
      }

      const word = index.words[id];

      // Exact polytonic match check
      if (plainExact && exactMatchesQuery(word, posting, q, queryLower, true)) {
        if (isHeadword) {
          tier1ExactBase.push(word);
          baseMatchedIds.add(id);
        } else {
          tier2ExactForm.push({ id, word });
          formMatchedIds.add(id);
        }
        continue;
      }

      // 3-u8 diacritic filter (direct byte comparisons)
      if (hasDiacritics) {
        if (q.overflow || (posting.flags & analysisFlags.overflow)) {
          if (!matchesOverflow(word, posting.flags, queryNfd)) continue;
        } else {
          if (q.breath !== 0 && posting.breath !== q.breath) continue;
          if (q.accent !== 0 && posting.accent !== q.accent) continue;
          if (q.iota !== 0 && posting.iota !== q.iota) continue;
        }
      }

      if (isHeadword) {
        if (plainExact) tier3PlainBaseExact.push(word);
        else tier3PlainBasePrefix.push(word);
        baseMatchedIds.add(id);
      } else {
        if (plainExact) tier4PlainFormExact.push({ id, word });
        else tier4PlainFormPrefix.push({ id, word });
        formMatchedIds.add(id);
      }
    }
  }

  return [
    ...tier1ExactBase,
    ...tier2ExactForm.filter((item) => !baseMatchedIds.has(item.id)).map((item) => item.word),
    ...tier3PlainBaseExact,
    ...tier3PlainBasePrefix,
    ...tier4PlainFormExact.filter((item) => !baseMatchedIds.has(item.id)).map((item) => item.word),
    ...tier4PlainFormPrefix.filter((item) => !baseMatchedIds.has(item.id)).map((item) => item.word),
  ];
}

/**
 * Compute valid next Greek letters from the DMIX v1 binary index.
 * Fast path (no diacritics): 25 checkpoint binary searches, zero full scan.
 */
export function getAvailableNextLettersBinary(
  index: BinarySearchIndex,
  rawQuery: string,
): Set<string> {
  const enabled = new Set<string>();
  if (index.words.length === 0 || index.binary.header.wordCount === 0) {
    return enabled;
  }

  const queryLower = rawQuery.trim().toLowerCase();
  if (!queryLower) {
    for (const ch of GREEK_LETTERS) {
      if (index.binary.hasPrefix(ch)) enabled.add(ch);
    }
    return enabled;
  }

  const q = encodeQueryDiacritics(queryLower);
  if (!q.plain) return enabled;

  const hasDiacritics = q.breath !== 0 || q.accent !== 0 || q.iota !== 0 || q.overflow;
  if (!hasDiacritics) {
    for (const ch of GREEK_LETTERS) {
      if (index.binary.hasPrefix(q.plain + ch)) enabled.add(ch);
    }
    return enabled;
  }

  const queryNfd = queryLower.normalize('NFD');
  for (const wordRec of index.binary.prefix(q.plain)) {
    if (wordRec.word.length <= q.plain.length) continue;
    const nextChar = wordRec.word[q.plain.length];
    if (enabled.has(nextChar)) continue;

    for (const posting of index.binary.analyses(wordRec)) {
      if (q.overflow || (posting.flags & analysisFlags.overflow)) {
        const word = index.words[posting.articleId];
        if (matchesOverflow(word, posting.flags, queryNfd)) {
          enabled.add(nextChar);
          break;
        }
      } else {
        if (q.breath !== 0 && posting.breath !== q.breath) continue;
        if (q.accent !== 0 && posting.accent !== q.accent) continue;
        if (q.iota !== 0 && posting.iota !== q.iota) continue;
        enabled.add(nextChar);
        break;
      }
    }
  }

  return enabled;
}

/**
 * Compute combining diacritic marks still composable onto the last typed letter.
 */
export function getAvailableDiacriticsBinary(
  index: BinarySearchIndex,
  rawQuery: string,
): Set<string> {
  const available = new Set<string>();
  if (index.words.length === 0 || !rawQuery || /\s$/.test(rawQuery)) {
    return available;
  }

  const queryLower = rawQuery.trim().toLowerCase();
  if (!queryLower) return available;

  const q = encodeQueryDiacritics(queryLower);
  if (!q.plain) return available;

  const targetPos = q.plain.length; // 1-based position of last typed letter
  if (targetPos > 31) return available;

  for (const wordRec of index.binary.prefix(q.plain)) {
    for (const posting of index.binary.analyses(wordRec)) {
      if (posting.flags & analysisFlags.overflow) continue;
      if (q.breath !== 0 && posting.breath !== q.breath) continue;
      if (q.accent !== 0 && posting.accent !== q.accent) continue;
      if (q.iota !== 0 && posting.iota !== q.iota) continue;

      if (q.breath === 0 && posting.breath !== 0 && (posting.breath & 0x1f) === targetPos) {
        available.add((posting.breath >> 5) === 1 ? ROUGH_BREATH : SMOOTH_BREATH);
      }
      if (q.accent === 0 && posting.accent !== 0 && (posting.accent & 0x1f) === targetPos) {
        const t = posting.accent >> 5;
        available.add(t === 2 ? CIRCUMFLEX : t === 1 ? GRAVE : ACUTE);
      }
      if (q.iota === 0 && posting.iota === targetPos) {
        available.add(IOTA_SUB);
      }
    }
    if (available.size === 6) break;
  }

  return available;
}
