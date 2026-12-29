import { gunzipSync, strFromU8 } from 'fflate';
import type { PrecompiledSearchIndex } from '../search/searchDictionary';

export interface DictionarySubEntry {
  grammar?: string;
  description?: string;
}

export interface DictionaryWord {
  headword: string;
  plain: string;
  forms?: string[];
  entries: DictionarySubEntry[];
}

function decodeJsonPayload<T>(bytes: Uint8Array): T {
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  const jsonText = strFromU8(isGzip ? gunzipSync(bytes) : bytes);
  return JSON.parse(jsonText) as T;
}

export function decompressDictionary(compressed: Uint8Array): DictionaryWord[] {
  return decodeJsonPayload<DictionaryWord[]>(compressed);
}

export async function fetchDictionary(
  url = `${import.meta.env.BASE_URL}data/ekalba_gr_lt_minimal.json.gz`,
): Promise<DictionaryWord[]> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Nepavyko įkelti žodyno (${response.status})`);
  }
  const buffer = await response.arrayBuffer();
  return decompressDictionary(new Uint8Array(buffer));
}

export async function fetchBinaryIndex(
  url = `${import.meta.env.BASE_URL}data/ekalba_gr_lt_index.bin.gz`,
): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Nepavyko įkelti binarinio indekso (${response.status})`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  return isGzip ? gunzipSync(bytes) : bytes;
}

export async function fetchPrecompiledIndex(
  url = `${import.meta.env.BASE_URL}data/ekalba_gr_lt_index.json.gz`,
): Promise<PrecompiledSearchIndex> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Nepavyko įkelti indekso (${response.status})`);
  }
  const buffer = await response.arrayBuffer();
  return decodeJsonPayload<PrecompiledSearchIndex>(new Uint8Array(buffer));
}
