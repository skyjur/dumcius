import { gunzipSync, strFromU8 } from 'fflate';

export interface DictionarySubEntry {
  grammar?: string;
  description?: string;
}

export interface DictionaryWord {
  headword: string;
  plain: string;
  entries: DictionarySubEntry[];
}

export function decompressDictionary(compressed: Uint8Array): DictionaryWord[] {
  const decompressed = gunzipSync(compressed);
  const jsonText = strFromU8(decompressed);
  return JSON.parse(jsonText) as DictionaryWord[];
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
