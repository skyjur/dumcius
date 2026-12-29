export interface SlimWord {
  headword: string;
  forms?: string[];
}

export interface SerializedSearchResult {
  articleId: number;
  isHeadwordMatch: boolean;
  grammarId: number;
  sourceMask: number;
  /** Pre-resolved for the initial visible slice. */
  matchedForm?: string;
  grammarLabel?: string;
  grammarFull?: string;
  /** Raw offsets kept for lazy resolution on pagination. */
  keyStart?: number;
  keyLen?: number;
  breath?: number;
  accent?: number;
  iota?: number;
}

export interface ResolveItemRequest {
  index: number;
  isHeadwordMatch: boolean;
  grammarId: number;
  keyStart?: number;
  keyLen?: number;
  breath?: number;
  accent?: number;
  iota?: number;
}

export interface ResolvedItemDetail {
  index: number;
  matchedForm?: string;
  grammarLabel?: string;
  grammarFull?: string;
}

export type SearchWorkerRequest =
  | {
      type: 'initBinaryUrl';
      words: SlimWord[];
      binaryUrl: string;
    }
  | {
      type: 'initBinaryBytes';
      words: SlimWord[];
      binaryBytes: Uint8Array;
    }
  | {
      type: 'search';
      id: number;
      query: string;
      resolveCount: number;
    }
  | {
      type: 'resolve';
      id: number;
      items: ResolveItemRequest[];
    };

export type SearchWorkerResponse =
  | {
      type: 'ready';
      kind: 'binary';
      wordCount: number;
      initialEnabledLetters: string[];
    }
  | {
      type: 'ready';
      kind: 'none';
    }
  | {
      type: 'searchResult';
      id: number;
      query: string;
      results: SerializedSearchResult[];
      enabledLetters: string[];
      enabledDiacritics: string[];
    }
  | {
      type: 'resolveResult';
      id: number;
      query: string;
      details: ResolvedItemDetail[];
    };
