import { gunzipSync } from 'fflate';
import type { DictionaryWord } from '../data/loadDictionary';
import {
  decodeGrammar,
  formatGrammarLt,
  formatGrammarLtFull,
  getAvailableDiacriticsBinary,
  getAvailableNextLettersBinary,
  openBinaryIndex,
  resolveMatchedForm,
  searchBinaryIndexDetailed,
  type BinarySearchIndex,
  type SearchResult,
} from './binaryIndex';
import type {
  ResolvedItemDetail,
  ResolveItemRequest,
  SearchWorkerRequest,
  SearchWorkerResponse,
  SerializedSearchResult,
  SlimWord,
} from './searchWorkerProtocol';

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<SearchWorkerRequest>) => void) | null;
  postMessage: (message: SearchWorkerResponse) => void;
};

let binaryIndex: BinarySearchIndex | null = null;
let currentQuery = '';

function resolveDetail(
  index: BinarySearchIndex,
  item: {
    isHeadwordMatch: boolean;
    grammarId: number;
    keyStart?: number;
    keyLen?: number;
    breath?: number;
    accent?: number;
    iota?: number;
  },
): Omit<ResolvedItemDetail, 'index'> {
  if (item.isHeadwordMatch) return {};
  const matchedForm = resolveMatchedForm(index, {
    word: index.words[0],
    isHeadwordMatch: false,
    grammarId: item.grammarId,
    sourceMask: 0,
    _keyStart: item.keyStart,
    _keyLen: item.keyLen,
    _breath: item.breath,
    _accent: item.accent,
    _iota: item.iota,
  });
  let grammarLabel: string | undefined;
  let grammarFull: string | undefined;
  if (item.grammarId > 0) {
    const features = decodeGrammar(index.binary.grammarAt(item.grammarId));
    grammarLabel = formatGrammarLt(features);
    grammarFull = formatGrammarLtFull(features);
  }
  return { matchedForm, grammarLabel, grammarFull };
}

function serializeResult(
  index: BinarySearchIndex,
  item: SearchResult,
  shouldResolve: boolean,
): SerializedSearchResult {
  const base: SerializedSearchResult = {
    articleId: item.articleId ?? 0,
    isHeadwordMatch: item.isHeadwordMatch,
    grammarId: item.grammarId,
    sourceMask: item.sourceMask,
  };
  if (shouldResolve && !item.isHeadwordMatch) {
    const detail = resolveDetail(index, {
      isHeadwordMatch: false,
      grammarId: item.grammarId,
      keyStart: item._keyStart,
      keyLen: item._keyLen,
      breath: item._breath,
      accent: item._accent,
      iota: item._iota,
    });
    base.matchedForm = detail.matchedForm;
    base.grammarLabel = detail.grammarLabel;
    base.grammarFull = detail.grammarFull;
    return base;
  }
  if (!item.isHeadwordMatch) {
    base.keyStart = item._keyStart;
    base.keyLen = item._keyLen;
    base.breath = item._breath;
    base.accent = item._accent;
    base.iota = item._iota;
  }
  return base;
}

function initFromBytes(words: SlimWord[], bytes: Uint8Array): void {
  try {
    const binary = openBinaryIndex(bytes);
    if (binary.header.articleCount !== words.length) {
      binaryIndex = null;
      workerScope.postMessage({ type: 'ready', kind: 'none' });
      return;
    }
    // searchBinaryIndexDetailed / keyboard helpers only read headword & forms.
    binaryIndex = {
      kind: 'binary',
      words: words as DictionaryWord[],
      binary,
    };
    const initialEnabledLetters = Array.from(
      getAvailableNextLettersBinary(binaryIndex, ''),
    );
    workerScope.postMessage({
      type: 'ready',
      kind: 'binary',
      wordCount: binary.header.wordCount,
      initialEnabledLetters,
    });
  } catch {
    binaryIndex = null;
    workerScope.postMessage({ type: 'ready', kind: 'none' });
  }
}

async function initFromUrl(words: SlimWord[], binaryUrl: string): Promise<void> {
  try {
    const response = await fetch(binaryUrl);
    if (!response.ok) {
      binaryIndex = null;
      workerScope.postMessage({ type: 'ready', kind: 'none' });
      return;
    }
    const raw = new Uint8Array(await response.arrayBuffer());
    const isGzip = raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b;
    const bytes = isGzip ? gunzipSync(raw) : raw;
    initFromBytes(words, bytes);
  } catch {
    binaryIndex = null;
    workerScope.postMessage({ type: 'ready', kind: 'none' });
  }
}

function handleSearch(id: number, query: string, resolveCount: number): void {
  currentQuery = query;
  if (!binaryIndex) {
    workerScope.postMessage({
      type: 'searchResult',
      id,
      query,
      results: [],
      enabledLetters: [],
      enabledDiacritics: [],
    });
    return;
  }

  const trimmed = query.trim();
  const enabledLetters = Array.from(
    getAvailableNextLettersBinary(binaryIndex, query),
  );
  const enabledDiacritics = Array.from(
    getAvailableDiacriticsBinary(binaryIndex, query),
  );
  const rawResults = trimmed
    ? searchBinaryIndexDetailed(binaryIndex, trimmed)
    : [];
  const results = rawResults.map((item, idx) =>
    serializeResult(binaryIndex!, item, idx < resolveCount),
  );

  workerScope.postMessage({
    type: 'searchResult',
    id,
    query,
    results,
    enabledLetters,
    enabledDiacritics,
  });
}

function handleResolve(id: number, items: ResolveItemRequest[]): void {
  if (!binaryIndex) {
    workerScope.postMessage({
      type: 'resolveResult',
      id,
      query: currentQuery,
      details: [],
    });
    return;
  }
  const details: ResolvedItemDetail[] = items.map((item) => ({
    index: item.index,
    ...resolveDetail(binaryIndex!, item),
  }));
  workerScope.postMessage({
    type: 'resolveResult',
    id,
    query: currentQuery,
    details,
  });
}

workerScope.onmessage = (event) => {
  const msg = event.data;
  switch (msg.type) {
    case 'initBinaryUrl':
      void initFromUrl(msg.words, msg.binaryUrl);
      break;
    case 'initBinaryBytes':
      initFromBytes(msg.words, msg.binaryBytes);
      break;
    case 'search':
      handleSearch(msg.id, msg.query, msg.resolveCount);
      break;
    case 'resolve':
      handleResolve(msg.id, msg.items);
      break;
  }
};
