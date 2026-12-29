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

  /** Raw read-only byte array backing this index (for zero-allocation scans). */
  const rawBytes = bytes;

  function compareRange(
    offset: number,
    len: number,
    needle: Uint8Array,
  ): number {
    const n = len < needle.length ? len : needle.length;
    for (let i = 0; i < n; i++) {
      const diff = rawBytes[offset + i] - needle[i];
      if (diff !== 0) return diff;
    }
    return len - needle.length;
  }

  function startsWithRange(
    offset: number,
    len: number,
    needle: Uint8Array,
  ): boolean {
    if (len < needle.length) return false;
    for (let i = 0; i < needle.length; i++) {
      if (rawBytes[offset + i] !== needle[i]) return false;
    }
    return true;
  }

  function firstCandidateOffset(key: Uint8Array): number {
    let low = 0;
    let high = header.checkpointCount;
    const cpOff = header.checkpointOffset;
    while (low < high) {
      const mid = (low + high) >>> 1;
      const recOff = data.getUint32(cpOff + mid * 4, LITTLE_ENDIAN);
      const recLen = rawBytes[recOff];
      if (compareRange(recOff + WORD_HEADER_BYTES, recLen, key) <= 0) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    const targetIdx = low > 0 ? low - 1 : 0;
    return data.getUint32(cpOff + targetIdx * 4, LITTLE_ENDIAN);
  }

  function asWord(record: ReturnType<typeof recordAt>): BinaryWord {
    return {
      word: textDecoder.decode(record.key),
      offset: record.offset,
      analysisCount: record.analysisCount,
    };
  }

  /** Fast existence check for a plain UTF-8 prefix (zero allocations). */
  function hasPrefix(queryPlain: string): boolean {
    if (!queryPlain || header.wordCount === 0) return false;
    const key = textEncoder.encode(queryPlain);
    let offset = firstCandidateOffset(key);
    const end = header.grammarOffset;
    while (offset < end) {
      const keyLen = rawBytes[offset];
      const count = rawBytes[offset + 1] | (rawBytes[offset + 2] << 8);
      const keyStart = offset + WORD_HEADER_BYTES;
      const next = keyStart + keyLen + count * ANALYSIS_BYTES;
      if (compareRange(keyStart, keyLen, key) < 0) {
        offset = next;
        continue;
      }
      return startsWithRange(keyStart, keyLen, key);
    }
    return false;
  }

  /**
   * Zero-allocation prefix scan over raw bytes.
   * Return false from visitor to stop early.
   */
  function forEachPrefix(
    queryPlain: string,
    visitor: (
      keyStart: number,
      keyLen: number,
      analysisOffset: number,
      analysisCount: number,
    ) => boolean | void,
  ): void {
    if (!queryPlain || header.wordCount === 0) return;
    const key = textEncoder.encode(queryPlain);
    let offset = firstCandidateOffset(key);
    const end = header.grammarOffset;
    while (offset < end) {
      const keyLen = rawBytes[offset];
      const count = rawBytes[offset + 1] | (rawBytes[offset + 2] << 8);
      const keyStart = offset + WORD_HEADER_BYTES;
      const analysisOffset = keyStart + keyLen;
      const next = analysisOffset + count * ANALYSIS_BYTES;
      if (compareRange(keyStart, keyLen, key) < 0) {
        offset = next;
        continue;
      }
      if (!startsWithRange(keyStart, keyLen, key)) return;
      if (visitor(keyStart, keyLen, analysisOffset, count) === false) return;
      offset = next;
    }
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
    rawBytes,
    hasPrefix,
    forEachPrefix,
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

const DIACRITIC_CAPABLE = new Set(['α', 'ε', 'η', 'ι', 'ο', 'υ', 'ω', 'ρ']);

function exactMatchesQueryRaw(
  word: DictionaryWord,
  flags: number,
  breath: number,
  accent: number,
  iota: number,
  q: QueryDiacritics,
  rawQueryLower: string,
): boolean {
  if (flags & analysisFlags.headword) {
    return word.headword.toLowerCase() === rawQueryLower;
  }
  if (q.overflow || (flags & analysisFlags.overflow)) {
    if (word.forms) {
      return word.forms.some((f) => f.toLowerCase() === rawQueryLower);
    }
    return false;
  }
  return breath === q.breath && accent === q.accent && iota === q.iota;
}

export interface SearchResult {
  word: DictionaryWord;
  /** Dictionary array index (present on binary index results). */
  articleId?: number;
  isHeadwordMatch: boolean;
  /** Only decoded lazily for displayed results via resolveMatchedForm(). */
  matchedForm?: string;
  grammarId: number;
  sourceMask: number;
  /** Raw offsets for lazy form decoding (present on binary form matches). */
  _keyStart?: number;
  _keyLen?: number;
  _breath?: number;
  _accent?: number;
  _iota?: number;
}

const POS_LT: Record<string, string> = {
  NOUN: 'subst.',
  PROPN: 'n. pr.',
  VERB: 'verb.',
  AUX: 'verb. aux.',
  PARTICIPLE: 'part.',
  ADJ: 'adi.',
  ADV: 'adv.',
  PRON: 'pron.',
  NUM: 'num.',
  ADP: 'praep.',
  CONJ: 'conj.',
  CCONJ: 'conj.',
  SCONJ: 'conj.',
  INTJ: 'interj.',
  PART: 'partic.',
  DET: 'art.',
};

const CASE_LT: Record<string, string> = {
  nominative: 'nom.',
  genitive: 'gen.',
  dative: 'dat.',
  accusative: 'acc.',
  vocative: 'voc.',
};

const NUMBER_LT: Record<string, string> = {
  singular: 'sg.',
  dual: 'du.',
  plural: 'pl.',
};

const GENDER_LT: Record<string, string> = {
  masculine: 'masc.',
  feminine: 'fem.',
  neuter: 'neut.',
};

const TENSE_LT: Record<string, string> = {
  present: 'praes.',
  imperfect: 'imperf.',
  future: 'fut.',
  aorist: 'aor.',
  perfect: 'perf.',
  pluperfect: 'plusq.',
  future_perfect: 'fut. perf.',
};

const MOOD_LT: Record<string, string> = {
  indicative: 'ind.',
  subjunctive: 'coni.',
  optative: 'opt.',
  imperative: 'imperat.',
};

const VOICE_LT: Record<string, string> = {
  active: 'act.',
  middle: 'med.',
  passive: 'pass.',
  mediopassive: 'med.-pass.',
};

const VERB_FORM_LT: Record<string, string> = {
  infinitive: 'inf.',
  participle: 'part.',
  verbal_adjective: 'adi. verb.',
};

const DEGREE_LT: Record<string, string> = {
  comparative: 'comp.',
  superlative: 'superl.',
};

const DIALECT_LT: Record<string, string> = {
  attic: 'Att.',
  ionic: 'Ion.',
  doric: 'Dor.',
  aeolic: 'Aeol.',
  epic: 'ep.',
  koine: 'koine',
};

interface GrammarLabelTables {
  pos: Record<string, string>;
  case: Record<string, string>;
  number: Record<string, string>;
  gender: Record<string, string>;
  tense: Record<string, string>;
  mood: Record<string, string>;
  voice: Record<string, string>;
  verb_form: Record<string, string>;
  degree: Record<string, string>;
  dialect: Record<string, string>;
  personSuffix: string;
}

const GRAMMAR_LT_SHORT: GrammarLabelTables = {
  pos: POS_LT,
  case: CASE_LT,
  number: NUMBER_LT,
  gender: GENDER_LT,
  tense: TENSE_LT,
  mood: MOOD_LT,
  voice: VOICE_LT,
  verb_form: VERB_FORM_LT,
  degree: DEGREE_LT,
  dialect: DIALECT_LT,
  personSuffix: ' pers.',
};

const GRAMMAR_LT_FULL: GrammarLabelTables = {
  pos: {
    NOUN: 'daiktavardis',
    PROPN: 'tikrinis daiktavardis',
    VERB: 'veiksmažodis',
    AUX: 'pagalbinis veiksmažodis',
    PARTICIPLE: 'dalyvis',
    ADJ: 'būdvardis',
    ADV: 'prieveiksmis',
    PRON: 'įvardis',
    NUM: 'skaitvardis',
    ADP: 'prielinksnis',
    CONJ: 'jungtukas',
    CCONJ: 'sujungiamasis jungtukas',
    SCONJ: 'prijungiamasis jungtukas',
    INTJ: 'jaustukas',
    PART: 'dalelytė',
    DET: 'artikelis',
  },
  case: {
    nominative: 'vardininkas',
    genitive: 'kilmininkas',
    dative: 'naudininkas',
    accusative: 'galininkas',
    vocative: 'šauksmininkas',
  },
  number: {
    singular: 'vienaskaita',
    dual: 'dviskaita',
    plural: 'daugiskaita',
  },
  gender: {
    masculine: 'vyriškoji giminė',
    feminine: 'moteriškoji giminė',
    neuter: 'bevardė giminė',
  },
  tense: {
    present: 'praesens (esamasis laikas)',
    imperfect: 'imperfectum (būtasis eigos laikas)',
    future: 'futurum (būsimasis laikas)',
    aorist: 'aoristus (būtasis įvykio laikas)',
    perfect: 'perfectum (būtasis atliktinis laikas)',
    pluperfect: 'plusquamperfectum (seniau būtasis laikas)',
    future_perfect: 'futurum perfectum (būsimasis atliktinis laikas)',
  },
  mood: {
    indicative: 'tiesioginė nuosaka',
    subjunctive: 'tariamoji nuosaka',
    optative: 'optatyvas (geidžiamoji nuosaka)',
    imperative: 'liepiamoji nuosaka',
  },
  voice: {
    active: 'veikiamoji rūšis',
    middle: 'vidurinė rūšis',
    passive: 'neveikiamoji rūšis',
    mediopassive: 'vidurinė arba neveikiamoji rūšis',
  },
  verb_form: {
    infinitive: 'bendratis',
    participle: 'dalyvis',
    verbal_adjective: 'veiksmažodinis būdvardis',
  },
  degree: {
    comparative: 'aukštesnysis laipsnis',
    superlative: 'aukščiausiasis laipsnis',
  },
  dialect: {
    attic: 'Atikos tarmė',
    ionic: 'jonėnų tarmė',
    doric: 'dorėnų tarmė',
    aeolic: 'eolėnų tarmė',
    epic: 'epinė kalba',
    koine: 'koinė',
  },
  personSuffix: ' asmuo',
};

function mapJoin(values: string[], table: Record<string, string>): string {
  return values.map((v) => table[v] ?? v).join('/');
}

function formatGrammarWithTables(
  features: GrammarFeatures,
  tables: GrammarLabelTables,
): string {
  const parts: string[] = [];
  if (features.pos.length) parts.push(mapJoin(features.pos, tables.pos));
  if (features.tense.length) parts.push(mapJoin(features.tense, tables.tense));
  if (features.verb_form.length) {
    const vf = features.verb_form.filter((v) => v !== 'finite');
    if (vf.length) parts.push(mapJoin(vf, tables.verb_form));
  }
  if (features.mood.length) parts.push(mapJoin(features.mood, tables.mood));
  if (features.voice.length) parts.push(mapJoin(features.voice, tables.voice));
  if (features.person.length) {
    parts.push(`${features.person.join('/')}${tables.personSuffix}`);
  }
  if (features.case.length) parts.push(mapJoin(features.case, tables.case));
  if (features.number.length) parts.push(mapJoin(features.number, tables.number));
  if (features.gender.length) parts.push(mapJoin(features.gender, tables.gender));
  if (features.degree.length) {
    const deg = features.degree.filter((d) => d !== 'positive');
    if (deg.length) parts.push(mapJoin(deg, tables.degree));
  }
  let label = parts.join(', ');
  if (features.dialect.length) {
    const dial = mapJoin(features.dialect, tables.dialect);
    label = label ? `${label} (${dial})` : `(${dial})`;
  }
  return label;
}

/**
 * Format decoded DMIX grammar features as a concise Lithuanian label
 * (e.g. "art., kilm., dgs., vyr./mot./bev." or "vksm., aor., ties., veik., 1 asm., vns.").
 */
export function formatGrammarLt(features: GrammarFeatures): string {
  return formatGrammarWithTables(features, GRAMMAR_LT_SHORT);
}

/**
 * Format decoded DMIX grammar features as a full Lithuanian explanation
 * (e.g. "artikelis, kilmininkas, daugiskaita, vyriškoji giminė/...").
 */
export function formatGrammarLtFull(features: GrammarFeatures): string {
  return formatGrammarWithTables(features, GRAMMAR_LT_FULL);
}

/**
 * Lazily decode the polytonic matched form string for a visible SearchResult.
 */
export function resolveMatchedForm(
  index: BinarySearchIndex,
  result: SearchResult,
): string | undefined {
  if (result.matchedForm) return result.matchedForm;
  if (result._keyStart === undefined || result._keyLen === undefined) {
    return undefined;
  }
  const plain = textDecoder.decode(
    index.binary.rawBytes.subarray(result._keyStart, result._keyStart + result._keyLen),
  );
  return reconstructDiacritics(
    plain,
    result._breath ?? 0,
    result._accent ?? 0,
    result._iota ?? 0,
  );
}

/**
 * Ranked Greek prefix search directly over the DMIX v1 binary index,
 * returning SearchResult items with lazy matched-form & grammar metadata.
 * Zero UTF-8 decoding during the scan itself.
 *
 * Order:
 *   1. Exact base form (headword === query)
 *   2. Exact morphological form (form === query)
 *   3. Exact plain base form (plain headword === queryPlain)
 *   4. Exact plain morphological form (plain form === queryPlain)
 *   5. Prefix match on base form
 *   6. Prefix match on morphological form
 */
export function searchBinaryIndexDetailed(
  index: BinarySearchIndex,
  rawQuery: string,
): SearchResult[] {
  const queryLower = rawQuery.trim().toLowerCase();
  if (!queryLower || index.words.length === 0) return [];

  const q = encodeQueryDiacritics(queryLower);
  if (!q.plain) return [];

  const queryByteLen = textEncoder.encode(q.plain).length;
  const hasDiacritics = q.breath !== 0 || q.accent !== 0 || q.iota !== 0 || q.overflow;
  const queryNfd = hasDiacritics ? queryLower.normalize('NFD') : '';

  const tier1ExactBase: SearchResult[] = [];
  const tier2ExactForm: { id: number; result: SearchResult }[] = [];
  const tier3PlainBaseExact: SearchResult[] = [];
  const tier3PlainBasePrefix: SearchResult[] = [];
  const tier4PlainFormExact: { id: number; result: SearchResult }[] = [];
  const tier4PlainFormPrefix: { id: number; result: SearchResult }[] = [];

  const baseMatched = new Uint8Array(index.words.length);
  const formMatched = new Uint8Array(index.words.length);
  const raw = index.binary.rawBytes;
  const words = index.words;
  const qBreath = q.breath;
  const qAccent = q.accent;
  const qIota = q.iota;
  const qOverflow = q.overflow;

  index.binary.forEachPrefix(q.plain, (keyStart, keyLen, analysisOffset, analysisCount) => {
    const plainExact = keyLen === queryByteLen;
    let off = analysisOffset;

    for (let i = 0; i < analysisCount; i++, off += ANALYSIS_BYTES) {
      const id = raw[off] | (raw[off + 1] << 8);
      const flags = raw[off + 5];
      const isHeadword = (flags & analysisFlags.headword) !== 0;

      if (!isHeadword) {
        if (baseMatched[id] || formMatched[id]) continue;
      } else if (baseMatched[id]) {
        continue;
      }

      const breath = raw[off + 6];
      const accent = raw[off + 7];
      const iota = raw[off + 8];
      const grammarId = raw[off + 2] | (raw[off + 3] << 8);
      const sourceMask = raw[off + 4];
      const word = words[id];

      if (plainExact && exactMatchesQueryRaw(word, flags, breath, accent, iota, q, queryLower)) {
        if (isHeadword) {
          tier1ExactBase.push({ word, articleId: id, isHeadwordMatch: true, grammarId, sourceMask });
          baseMatched[id] = 1;
        } else {
          tier2ExactForm.push({
            id,
            result: {
              word,
              articleId: id,
              isHeadwordMatch: false,
              grammarId,
              sourceMask,
              _keyStart: keyStart,
              _keyLen: keyLen,
              _breath: breath,
              _accent: accent,
              _iota: iota,
            },
          });
          formMatched[id] = 1;
        }
        continue;
      }

      if (hasDiacritics) {
        if (qOverflow || (flags & analysisFlags.overflow)) {
          if (!matchesOverflow(word, flags, queryNfd)) continue;
        } else {
          if (qBreath !== 0 && breath !== qBreath) continue;
          if (qAccent !== 0 && accent !== qAccent) continue;
          if (qIota !== 0 && iota !== qIota) continue;
        }
      }

      if (isHeadword) {
        const res: SearchResult = { word, articleId: id, isHeadwordMatch: true, grammarId, sourceMask };
        if (plainExact) tier3PlainBaseExact.push(res);
        else tier3PlainBasePrefix.push(res);
        baseMatched[id] = 1;
      } else {
        const res: SearchResult = {
          word,
          articleId: id,
          isHeadwordMatch: false,
          grammarId,
          sourceMask,
          _keyStart: keyStart,
          _keyLen: keyLen,
          _breath: breath,
          _accent: accent,
          _iota: iota,
        };
        if (plainExact) tier4PlainFormExact.push({ id, result: res });
        else tier4PlainFormPrefix.push({ id, result: res });
        formMatched[id] = 1;
      }
    }
  });

  const out: SearchResult[] = [];
  for (let i = 0; i < tier1ExactBase.length; i++) out.push(tier1ExactBase[i]);
  for (let i = 0; i < tier2ExactForm.length; i++) {
    const item = tier2ExactForm[i];
    if (!baseMatched[item.id]) out.push(item.result);
  }
  for (let i = 0; i < tier3PlainBaseExact.length; i++) out.push(tier3PlainBaseExact[i]);
  for (let i = 0; i < tier4PlainFormExact.length; i++) {
    const item = tier4PlainFormExact[i];
    if (!baseMatched[item.id]) out.push(item.result);
  }
  for (let i = 0; i < tier3PlainBasePrefix.length; i++) out.push(tier3PlainBasePrefix[i]);
  for (let i = 0; i < tier4PlainFormPrefix.length; i++) {
    const item = tier4PlainFormPrefix[i];
    if (!baseMatched[item.id]) out.push(item.result);
  }
  return out;
}

/**
 * Convenience wrapper returning bare DictionaryWord[] for callers/tests
 * that don't need matched-form or grammar metadata.
 */
export function searchBinaryIndex(
  index: BinarySearchIndex,
  rawQuery: string,
): DictionaryWord[] {
  return searchBinaryIndexDetailed(index, rawQuery).map((r) => r.word);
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

  const queryByteLen = textEncoder.encode(q.plain).length;
  const queryNfd = queryLower.normalize('NFD');
  const raw = index.binary.rawBytes;
  const words = index.words;
  const qBreath = q.breath;
  const qAccent = q.accent;
  const qIota = q.iota;
  const qOverflow = q.overflow;

  index.binary.forEachPrefix(q.plain, (keyStart, keyLen, analysisOffset, analysisCount) => {
    if (keyLen <= queryByteLen) return;
    const nextPos = keyStart + queryByteLen;
    const b0 = raw[nextPos];
    let charLen = 1;
    if (b0 >= 0xf0) charLen = 4;
    else if (b0 >= 0xe0) charLen = 3;
    else if (b0 >= 0xc0) charLen = 2;
    if (nextPos + charLen > keyStart + keyLen) return;
    const nextChar = textDecoder.decode(raw.subarray(nextPos, nextPos + charLen));
    if (enabled.has(nextChar)) return;

    let off = analysisOffset;
    for (let i = 0; i < analysisCount; i++, off += ANALYSIS_BYTES) {
      const id = raw[off] | (raw[off + 1] << 8);
      const flags = raw[off + 5];
      if (qOverflow || (flags & analysisFlags.overflow)) {
        if (matchesOverflow(words[id], flags, queryNfd)) {
          enabled.add(nextChar);
          return;
        }
      } else {
        if (qBreath !== 0 && raw[off + 6] !== qBreath) continue;
        if (qAccent !== 0 && raw[off + 7] !== qAccent) continue;
        if (qIota !== 0 && raw[off + 8] !== qIota) continue;
        enabled.add(nextChar);
        return;
      }
    }
  });

  return enabled;
}

/**
 * Compute combining diacritic marks still composable onto the last typed letter.
 * Short-circuits immediately for consonants (only vowels + ρ take these marks)
 * and uses zero-allocation byte scanning with a 6-bit early exit mask.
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

  const lastChar = q.plain[q.plain.length - 1];
  if (!DIACRITIC_CAPABLE.has(lastChar)) return available;

  const targetPos = q.plain.length; // 1-based position of last typed letter
  if (targetPos > 31) return available;

  const raw = index.binary.rawBytes;
  const qBreath = q.breath;
  const qAccent = q.accent;
  const qIota = q.iota;
  let mask = 0; // bit0=smooth, bit1=rough, bit2=acute, bit3=grave, bit4=circ, bit5=iota

  index.binary.forEachPrefix(q.plain, (_keyStart, _keyLen, analysisOffset, analysisCount) => {
    let off = analysisOffset;
    for (let i = 0; i < analysisCount; i++, off += ANALYSIS_BYTES) {
      if (raw[off + 5] & analysisFlags.overflow) continue;
      const breath = raw[off + 6];
      const accent = raw[off + 7];
      const iota = raw[off + 8];
      if (qBreath !== 0 && breath !== qBreath) continue;
      if (qAccent !== 0 && accent !== qAccent) continue;
      if (qIota !== 0 && iota !== qIota) continue;

      if (qBreath === 0 && breath !== 0 && (breath & 0x1f) === targetPos) {
        mask |= (breath >> 5) === 1 ? 1 << 1 : 1 << 0;
      }
      if (qAccent === 0 && accent !== 0 && (accent & 0x1f) === targetPos) {
        const t = accent >> 5;
        mask |= t === 2 ? 1 << 4 : t === 1 ? 1 << 3 : 1 << 2;
      }
      if (qIota === 0 && iota === targetPos) {
        mask |= 1 << 5;
      }
    }
    if (mask === 0b111111) return false;
  });

  if (mask & (1 << 0)) available.add(SMOOTH_BREATH);
  if (mask & (1 << 1)) available.add(ROUGH_BREATH);
  if (mask & (1 << 2)) available.add(ACUTE);
  if (mask & (1 << 3)) available.add(GRAVE);
  if (mask & (1 << 4)) available.add(CIRCUMFLEX);
  if (mask & (1 << 5)) available.add(IOTA_SUB);

  return available;
}
