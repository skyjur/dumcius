import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { DictionaryWord } from '../data/loadDictionary';
import {
  decodeGrammar,
  formatGrammarLt,
  formatGrammarLtFull,
  openBinaryIndex,
  resolveMatchedForm,
  searchBinaryIndexDetailed,
  type BinarySearchIndex,
} from './binaryIndex';

function loadProductionIndex(): BinarySearchIndex {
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
  return { kind: 'binary', words, binary };
}

const index = loadProductionIndex();

function getGrammarShort(grammarId: number): string {
  return formatGrammarLt(decodeGrammar(index.binary.grammarAt(grammarId)));
}

function getGrammarFull(grammarId: number): string {
  return formatGrammarLtFull(decodeGrammar(index.binary.grammarAt(grammarId)));
}

describe('production dictionary lookup results', () => {
  const pureNounCases: {
    query: string;
    expectedHeadword: string;
    expectedForm: string;
    expectedLabelContains: string[];
  }[] = [
    {
      query: 'βίου',
      expectedHeadword: 'βίος',
      expectedForm: 'βίου',
      expectedLabelContains: ['subst.', 'gen.', 'sg.', 'masc.'],
    },
    {
      query: 'πόλιν',
      expectedHeadword: 'πόλις',
      expectedForm: 'πόλιν',
      expectedLabelContains: ['subst.', 'acc.', 'sg.', 'fem.'],
    },
    {
      query: 'δύναμιν',
      expectedHeadword: 'δύναμις',
      expectedForm: 'δύναμιν',
      expectedLabelContains: ['subst.', 'acc.', 'sg.', 'fem.'],
    },
    {
      query: 'σώματος',
      expectedHeadword: 'σῶμα',
      expectedForm: 'σώματος',
      expectedLabelContains: ['subst.', 'gen.', 'sg.', 'neut.'],
    },
    {
      query: 'ὀνόματα',
      expectedHeadword: 'ὄνομα',
      expectedForm: 'ὀνόματα',
      expectedLabelContains: ['subst.', 'pl.', 'neut.'],
    },
    {
      query: 'χρήματα',
      expectedHeadword: 'χρῆμα',
      expectedForm: 'χρήματα',
      expectedLabelContains: ['subst.', 'pl.', 'neut.'],
    },
    {
      query: 'οὐσίαν',
      expectedHeadword: 'οὐσία',
      expectedForm: 'οὐσίαν',
      expectedLabelContains: ['subst.', 'acc.', 'sg.', 'fem.'],
    },
    {
      query: 'ἐθνῶν',
      expectedHeadword: 'ἔθνος',
      expectedForm: 'ἐθνῶν',
      expectedLabelContains: ['subst.', 'gen.', 'pl.', 'neut.'],
    },
    {
      query: 'παῖδας',
      expectedHeadword: 'παῖς',
      expectedForm: 'παῖδας',
      expectedLabelContains: ['subst.', 'acc.', 'pl.'],
    },
  ];

  it.each(pureNounCases)(
    'labels pure noun $query → $expectedHeadword as subst. (not adi.)',
    ({ query, expectedHeadword, expectedForm, expectedLabelContains }) => {
      const hit = searchBinaryIndexDetailed(index, query).find(
        (r) => r.word.headword === expectedHeadword,
      );
      expect(hit).toBeDefined();
      expect(hit!.isHeadwordMatch).toBe(false);
      expect(resolveMatchedForm(index, hit!)).toBe(expectedForm);
      const label = getGrammarShort(hit!.grammarId);
      for (const token of expectedLabelContains) {
        expect(label).toContain(token);
      }
      expect(label).not.toContain('adi.');
    },
  );

  it('resolves high-frequency article and pronoun forms to multi-form headwords', () => {
    const ton = searchBinaryIndexDetailed(index, 'των').find(
      (r) => r.word.headword === 'ὁ, ἡ, τό',
    );
    expect(ton).toBeDefined();
    expect(resolveMatchedForm(index, ton!)).toBe('τῶν');
    expect(getGrammarShort(ton!.grammarId)).toContain('art.');
    expect(getGrammarShort(ton!.grammarId)).toContain('gen.');
    expect(getGrammarShort(ton!.grammarId)).toContain('pl.');
    expect(getGrammarFull(ton!.grammarId)).toContain('artikelis');

    const toutou = searchBinaryIndexDetailed(index, 'τουτου').find(
      (r) => r.word.headword === 'οὗτος, αὕτη, τοῦτο',
    );
    expect(toutou).toBeDefined();
    expect(resolveMatchedForm(index, toutou!)).toBe('τούτου');
  });

  it('resolves suppletive and regular verb forms', () => {
    const enenkon = searchBinaryIndexDetailed(index, 'ηνεγκον').find(
      (r) => r.word.headword === 'φέρω',
    );
    expect(enenkon).toBeDefined();
    expect(resolveMatchedForm(index, enenkon!)).toBe('ἤνεγκον');

    const eipon = searchBinaryIndexDetailed(index, 'ειπον').find(
      (r) => r.word.headword === 'λέγω',
    );
    expect(eipon).toBeDefined();

    const lusai = searchBinaryIndexDetailed(index, 'λῦσαι').find(
      (r) => r.word.headword === 'λύω',
    );
    expect(lusai).toBeDefined();
    expect(resolveMatchedForm(index, lusai!)).toBe('λῦσαι');
    expect(getGrammarShort(lusai!.grammarId)).toContain('aor.');

    const lusaiPlain = searchBinaryIndexDetailed(index, 'λυσαι').find(
      (r) => r.word.headword === 'λύω',
    );
    expect(lusaiPlain).toBeDefined();
    expect(getGrammarShort(lusaiPlain!.grammarId)).toContain('aor.');
  });

  it('does not return excluded false-friend alignments', () => {
    const hena = searchBinaryIndexDetailed(index, 'ἕνα');
    expect(hena.some((r) => r.word.headword === 'ἔνος')).toBe(false);
  });
});
