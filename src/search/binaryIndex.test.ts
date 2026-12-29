import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { DictionaryWord } from '../data/loadDictionary';
import {
  decodeGrammar,
  encodeQueryDiacritics,
  formatGrammarLt,
  formatGrammarLtFull,
  getAvailableDiacriticsBinary,
  getAvailableNextLettersBinary,
  openBinaryIndex,
  reconstructDiacritics,
  resolveMatchedForm,
  searchBinaryIndex,
  searchBinaryIndexDetailed,
  type BinarySearchIndex,
} from './binaryIndex';

function buildFixtureWithPython(words: DictionaryWord[]): Uint8Array {
  const script = `
import io, json, sys
sys.path.insert(0, ${JSON.stringify(resolve(process.cwd(), 'pipelines'))})
from binary_index import write_index
from build_binary_index import build_records

words = json.loads(sys.stdin.read())
records = build_records(words)
buf = io.BytesIO()
write_index(records, buf, article_count=len(words))
sys.stdout.buffer.write(buf.getvalue())
`;
  const stdout = execFileSync('python3', ['-c', script], {
    input: JSON.stringify(words),
    maxBuffer: 16 * 1024 * 1024,
  });
  return new Uint8Array(stdout);
}

describe('encodeQueryDiacritics & reconstructDiacritics', () => {
  it('encodes 3 separate u8 slots (breath, accent, iota) using 1-based positions', () => {
    const a = encodeQueryDiacritics('ᾔδεσμαι');
    expect(a.plain).toBe('ηδεσμαι');
    expect(a.breath).toBe(1 | (0 << 5));
    expect(a.accent).toBe(1 | (0 << 5));
    expect(a.iota).toBe(1);
    expect(a.overflow).toBe(false);
    expect(reconstructDiacritics(a.plain, a.breath, a.accent, a.iota)).toBe('ᾔδεσμαι');

    const b = encodeQueryDiacritics('λῦσαι');
    expect(b.plain).toBe('λυσαι');
    expect(b.breath).toBe(0);
    expect(b.accent).toBe(2 | (2 << 5));
    expect(b.iota).toBe(0);
    expect(b.overflow).toBe(false);
    expect(reconstructDiacritics(b.plain, b.breath, b.accent, b.iota)).toBe('λῦσαι');
  });

  it('flags overflow when multiple accents occur', () => {
    const q = encodeQueryDiacritics('οἶκόνδε');
    expect(q.overflow).toBe(true);
  });
});

describe('DMIX v1 cross-language binary index', () => {
  const sample: DictionaryWord[] = [
    {
      headword: 'λόγος',
      plain: 'λογος',
      forms: [],
      entries: [{ grammar: 'ὁ', description: 'žodis' }],
    },
    {
      headword: 'λέγω',
      plain: 'λεγω',
      forms: ['εἶπον', 'λέξω'],
      entries: [{ grammar: 'aor. εἶπον, fut. λέξω', description: 'kalbėti' }],
    },
    {
      headword: 'εἶπον',
      plain: 'ειπον',
      forms: [],
      entries: [{ description: 'žr. λέγω' }],
    },
    {
      headword: 'ὼς',
      plain: 'ως',
      forms: [],
      entries: [{ description: 'taip (ὼ)' }],
    },
    {
      headword: 'ῲ',
      plain: 'ω',
      forms: [],
      entries: [{ description: 'kuriam (ῲ)' }],
    },
    {
      headword: 'ὠθέω',
      plain: 'ωθεω',
      forms: [],
      entries: [{ description: 'stumti' }],
    },
    {
      headword: 'οἶκόνδε',
      plain: 'οικονδε',
      forms: [],
      entries: [{ description: 'į namus' }],
    },
  ];

  const bytes = buildFixtureWithPython(sample);
  const binary = openBinaryIndex(bytes);
  binary.validate();
  const index: BinarySearchIndex = { kind: 'binary', words: sample, binary };

  it('ranks exact base > exact form > plain exact base > plain exact form > base prefix > form prefix', () => {
    expect(searchBinaryIndex(index, 'εἶπον').map((w) => w.headword)).toEqual([
      'εἶπον',
      'λέγω',
    ]);
    expect(searchBinaryIndex(index, 'λεξ').map((w) => w.headword)).toEqual(['λέγω']);
    expect(searchBinaryIndex(index, 'λογ').map((w) => w.headword)).toEqual(['λόγος']);

    const withPrefix: DictionaryWord[] = [
      {
        headword: 'λέγω',
        plain: 'λεγω',
        forms: ['εἶπον'],
        entries: [{ grammar: 'aor. εἶπον', description: 'kalbėti' }],
      },
      {
        headword: 'εἰπόντες',
        plain: 'ειποντες',
        forms: [],
        entries: [{ description: 'test' }],
      },
    ];
    const prefixBinary = openBinaryIndex(buildFixtureWithPython(withPrefix));
    const prefixIndex: BinarySearchIndex = {
      kind: 'binary',
      words: withPrefix,
      binary: prefixBinary,
    };
    expect(searchBinaryIndex(prefixIndex, 'ειπον').map((w) => w.headword)).toEqual([
      'λέγω',
      'εἰπόντες',
    ]);
  });

  it('narrows results and computes available diacritics with 3 u8 slots', () => {
    expect(searchBinaryIndex(index, 'ω').map((w) => w.headword)).toEqual([
      'ῲ',
      'ὠθέω',
      'ὼς',
    ]);
    expect(searchBinaryIndex(index, 'ὼ').map((w) => w.headword)).toEqual([
      'ῲ',
      'ὼς',
    ]);
    expect(searchBinaryIndex(index, 'ῲ').map((w) => w.headword)).toEqual(['ῲ']);
    expect(getAvailableDiacriticsBinary(index, 'ω')).toEqual(
      new Set(['\u0300', '\u0345', '\u0313']),
    );
    expect(getAvailableDiacriticsBinary(index, 'ὼ')).toEqual(new Set(['\u0345']));
    expect(getAvailableDiacriticsBinary(index, 'ῲ')).toEqual(new Set());
  });

  it('computes valid next letters via binary prefix probes', () => {
    expect(getAvailableNextLettersBinary(index, '')).toEqual(
      new Set(['λ', 'ε', 'ω', 'ο']),
    );
    expect(getAvailableNextLettersBinary(index, 'λ')).toEqual(new Set(['ε', 'ο']));
    expect(getAvailableNextLettersBinary(index, 'λέ')).toEqual(new Set(['γ', 'ξ']));
    expect(getAvailableNextLettersBinary(index, 'ζ')).toEqual(new Set());
  });

  it('handles overflow multi-accent words accurately', () => {
    expect(searchBinaryIndex(index, 'οἶκόνδε').map((w) => w.headword)).toEqual([
      'οἶκόνδε',
    ]);
  });
});

describe('production ekalba_gr_lt_index.bin.gz', () => {
  it('opens cleanly, passes full validate(), and answers real Greek queries', () => {
    const gzBin = new Uint8Array(
      readFileSync(resolve(process.cwd(), 'public/data/ekalba_gr_lt_index.bin.gz')),
    );
    const gzDict = new Uint8Array(
      readFileSync(resolve(process.cwd(), 'public/data/ekalba_gr_lt_minimal.json.gz')),
    );
    const words = JSON.parse(
      new TextDecoder('utf-8').decode(gunzipSync(gzDict)),
    ) as DictionaryWord[];
    const binary = openBinaryIndex(gunzipSync(gzBin));

    expect(binary.header.articleCount).toBe(words.length);
    binary.validate();

    const index: BinarySearchIndex = { kind: 'binary', words, binary };
    const lego = searchBinaryIndex(index, 'λεγω');
    expect(lego.some((w) => w.headword === 'λέγω')).toBe(true);

    const ainesa = searchBinaryIndex(index, 'ᾔνησα');
    expect(ainesa.length).toBeGreaterThan(0);
    expect(ainesa.some((w) => w.headword === 'αἰνέω')).toBe(true);

    const tonDetailed = searchBinaryIndexDetailed(index, 'των');
    const tonArticle = tonDetailed.find((r) => r.word.headword === 'ὁ, ἡ, τό');
    expect(tonArticle).toBeDefined();
    expect(tonArticle?.isHeadwordMatch).toBe(false);
    expect(resolveMatchedForm(index, tonArticle!)).toBe('τῶν');
    expect(tonArticle!.grammarId).toBeGreaterThan(0);
    const tonFeatures = decodeGrammar(index.binary.grammarAt(tonArticle!.grammarId));
    const tonLabel = formatGrammarLt(tonFeatures);
    expect(tonLabel).toContain('art.');
    expect(tonLabel).toContain('gen.');
    expect(tonLabel).toContain('pl.');

    const tonFull = formatGrammarLtFull(tonFeatures);
    expect(tonFull).toContain('artikelis');
    expect(tonFull).toContain('kilmininkas');
    expect(tonFull).toContain('daugiskaita');

    const enenkon = searchBinaryIndexDetailed(index, 'ηνεγκον');
    const phero = enenkon.find((r) => r.word.headword === 'φέρω');
    expect(phero).toBeDefined();
    expect(resolveMatchedForm(index, phero!)).toBe('ἤνεγκον');

    // Pure nouns mislabeled as adjective in Diorisis should be relabeled to subst. (noun)
    const biou = searchBinaryIndexDetailed(index, 'βίου');
    const bios = biou.find((r) => r.word.headword === 'βίος');
    expect(bios).toBeDefined();
    expect(bios?.isHeadwordMatch).toBe(false);
    const biosLabel = formatGrammarLt(
      decodeGrammar(index.binary.grammarAt(bios!.grammarId)),
    );
    expect(biosLabel).toContain('subst.');
    expect(biosLabel).not.toContain('adi.');

    const polin = searchBinaryIndexDetailed(index, 'πόλιν');
    const polis = polin.find((r) => r.word.headword === 'πόλις');
    expect(polis).toBeDefined();
    const polisLabel = formatGrammarLt(
      decodeGrammar(index.binary.grammarAt(polis!.grammarId)),
    );
    expect(polisLabel).toContain('subst.');
    expect(polisLabel).not.toContain('adi.');

    // Excluded mis-lemmatized ἕνος must not map ἕνα to ἔνος
    const hena = searchBinaryIndexDetailed(index, 'ἕνα');
    expect(hena.some((r) => r.word.headword === 'ἔνος')).toBe(false);
  });
});
