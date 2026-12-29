import type {
  ResolveItemRequest,
  SearchWorkerRequest,
  SearchWorkerResponse,
  SlimWord,
} from './searchWorkerProtocol';

export interface WorkerLike {
  onmessage: ((event: MessageEvent<SearchWorkerResponse>) => void) | null;
  postMessage: (message: SearchWorkerRequest) => void;
  terminate: () => void;
}

export interface SearchClientCallbacks {
  onReady?: (
    msg: Extract<SearchWorkerResponse, { type: 'ready' }>,
  ) => void;
  onSearchResult?: (
    msg: Extract<SearchWorkerResponse, { type: 'searchResult' }>,
  ) => void;
  onResolveResult?: (
    msg: Extract<SearchWorkerResponse, { type: 'resolveResult' }>,
  ) => void;
}

/**
 * Coordinates requests to the background search Web Worker.
 * Coalesces rapid search calls so intermediate stale queries are skipped
 * while a search is already in flight.
 */
export class SearchWorkerClient {
  private readonly worker: WorkerLike;
  private readonly callbacks: SearchClientCallbacks;
  private nextId = 1;
  private inFlight = false;
  private pendingSearch: { query: string; resolveCount: number } | null = null;
  private disposed = false;

  constructor(worker: WorkerLike, callbacks: SearchClientCallbacks) {
    this.worker = worker;
    this.callbacks = callbacks;
    this.worker.onmessage = (event) => {
      if (this.disposed) return;
      const msg = event.data;
      switch (msg.type) {
        case 'ready':
          this.callbacks.onReady?.(msg);
          break;
        case 'searchResult':
          this.inFlight = false;
          this.callbacks.onSearchResult?.(msg);
          this.flushPendingSearch();
          break;
        case 'resolveResult':
          this.callbacks.onResolveResult?.(msg);
          break;
      }
    };
  }

  initBinaryUrl(words: SlimWord[], binaryUrl: string): void {
    if (this.disposed) return;
    this.worker.postMessage({ type: 'initBinaryUrl', words, binaryUrl });
  }

  initBinaryBytes(words: SlimWord[], binaryBytes: Uint8Array): void {
    if (this.disposed) return;
    this.worker.postMessage({ type: 'initBinaryBytes', words, binaryBytes });
  }

  search(query: string, resolveCount: number): void {
    if (this.disposed) return;
    if (this.inFlight) {
      this.pendingSearch = { query, resolveCount };
      return;
    }
    this.inFlight = true;
    this.worker.postMessage({
      type: 'search',
      id: this.nextId++,
      query,
      resolveCount,
    });
  }

  resolve(items: ResolveItemRequest[]): void {
    if (this.disposed || items.length === 0) return;
    this.worker.postMessage({
      type: 'resolve',
      id: this.nextId++,
      items,
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pendingSearch = null;
    this.inFlight = false;
    this.worker.onmessage = null;
    this.worker.terminate();
  }

  private flushPendingSearch(): void {
    if (this.disposed || !this.pendingSearch) return;
    const next = this.pendingSearch;
    this.pendingSearch = null;
    this.search(next.query, next.resolveCount);
  }
}

export function createDefaultSearchWorker(): Worker {
  return new Worker(new URL('./search.worker.ts', import.meta.url), {
    type: 'module',
  });
}
