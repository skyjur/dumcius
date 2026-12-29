import { describe, expect, it, vi } from 'vitest';
import { SearchWorkerClient, type WorkerLike } from './searchClient';
import type { SearchWorkerRequest, SearchWorkerResponse } from './searchWorkerProtocol';

function createFakeWorker() {
  const posted: SearchWorkerRequest[] = [];
  const terminate = vi.fn();
  const worker: WorkerLike = {
    onmessage: null,
    postMessage(msg) {
      posted.push(msg);
    },
    terminate,
  };
  const emit = (msg: SearchWorkerResponse) => {
    worker.onmessage?.({ data: msg } as MessageEvent<SearchWorkerResponse>);
  };
  return { worker, posted, terminate, emit };
}

describe('SearchWorkerClient', () => {
  it('coalesces rapid searches so stale intermediate queries are skipped', () => {
    const fake = createFakeWorker();
    const received: string[] = [];
    const client = new SearchWorkerClient(fake.worker, {
      onSearchResult: (msg) => received.push(msg.query),
    });

    client.search('λ', 20);
    client.search('λε', 20);
    client.search('λεγ', 20);
    client.search('λεγω', 20);

    expect(fake.posted).toHaveLength(1);
    expect(fake.posted[0]).toEqual({
      type: 'search',
      id: 1,
      query: 'λ',
      resolveCount: 20,
    });

    fake.emit({
      type: 'searchResult',
      id: 1,
      query: 'λ',
      results: [],
      enabledLetters: ['ε', 'ο'],
      enabledDiacritics: [],
    });

    expect(received).toEqual(['λ']);
    expect(fake.posted).toHaveLength(2);
    expect(fake.posted[1]).toEqual({
      type: 'search',
      id: 2,
      query: 'λεγω',
      resolveCount: 20,
    });

    fake.emit({
      type: 'searchResult',
      id: 2,
      query: 'λεγω',
      results: [],
      enabledLetters: [],
      enabledDiacritics: [],
    });

    expect(received).toEqual(['λ', 'λεγω']);
  });

  it('forwards ready and resolveResult events and ignores messages after dispose', () => {
    const fake = createFakeWorker();
    const onReady = vi.fn();
    const onResolveResult = vi.fn();
    const client = new SearchWorkerClient(fake.worker, {
      onReady,
      onResolveResult,
    });

    fake.emit({
      type: 'ready',
      kind: 'binary',
      wordCount: 42,
      initialEnabledLetters: ['λ'],
    });
    expect(onReady).toHaveBeenCalledTimes(1);

    client.resolve([
      { index: 20, isHeadwordMatch: false, grammarId: 3, keyStart: 10, keyLen: 4 },
    ]);
    expect(fake.posted).toHaveLength(1);
    expect(fake.posted[0].type).toBe('resolve');

    fake.emit({
      type: 'resolveResult',
      id: 1,
      query: 'λ',
      details: [{ index: 20, matchedForm: 'λέγω' }],
    });
    expect(onResolveResult).toHaveBeenCalledTimes(1);

    client.dispose();
    expect(fake.terminate).toHaveBeenCalledTimes(1);
    expect(fake.worker.onmessage).toBeNull();
    client.search('α', 20);
    expect(fake.posted).toHaveLength(1);
  });
});
