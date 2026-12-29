import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GreekKeyboard } from './components/GreekKeyboard';
import { InstallHelp } from './components/InstallHelp';
import { Acronym, RichText } from './components/RichText';
import {
  fetchBinaryIndex,
  fetchDictionary,
  type DictionaryWord,
} from './data/loadDictionary';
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
} from './search/binaryIndex';
import {
  buildHeadwordLookup,
  normalizeCrossRefKey,
  resolveCrossReferences,
  type HeadwordLookup,
} from './search/crossReferences';
import {
  buildSearchIndex,
  getAvailableDiacritics,
  getAvailableNextLetters,
  searchDictionary,
  splitGreekUnits,
  type SearchIndex,
} from './search/searchDictionary';

const PAGE_SIZE = 20;
const MAX_CROSS_REF_DEPTH = 3;

function EmbeddedCrossReferences({
  description,
  sourceHeadword,
  lookup,
  visited,
  depth,
}: {
  description?: string;
  sourceHeadword: string;
  lookup: HeadwordLookup;
  visited: ReadonlySet<string>;
  depth: number;
}) {
  if (depth >= MAX_CROSS_REF_DEPTH || !description) return null;
  const targets = resolveCrossReferences(description, sourceHeadword, lookup, visited);
  if (targets.length === 0) return null;

  const nextVisited = new Set(visited);
  nextVisited.add(normalizeCrossRefKey(sourceHeadword).toLowerCase());

  return (
    <div className="cross-ref-list">
      {targets.map((targetWord) => {
        const isHomonym = targetWord.entries.length > 1;
        return (
          <div key={targetWord.headword} className="cross-ref-item">
            {targetWord.entries.map((entry, idx) => (
              <article
                key={`${targetWord.headword}-${idx}`}
                className={
                  idx > 0 ? 'sub-entry sub-entry-divider' : 'sub-entry'
                }
              >
                <div className="entry-head">
                  <span className="headword">
                    {targetWord.headword}
                    {isHomonym && (
                      <sup className="homonym-num">{idx + 1}</sup>
                    )}
                  </span>
                  {entry.grammar && (
                    <span className="entry-grammar">
                      {' '}
                      <RichText html={entry.grammar} />
                    </span>
                  )}
                </div>
                {entry.description && (
                  <div className="entry-description">
                    <RichText html={entry.description} />
                  </div>
                )}
                <EmbeddedCrossReferences
                  description={entry.description}
                  sourceHeadword={targetWord.headword}
                  lookup={lookup}
                  visited={nextVisited}
                  depth={depth + 1}
                />
              </article>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function formatLtPlural(
  count: number,
  one: string,
  few: string,
  many: string,
): string {
  const mod100 = Math.abs(count) % 100;
  const mod10 = Math.abs(count) % 10;
  if (mod100 >= 11 && mod100 <= 19) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 9) return few;
  return many;
}

export function App({
  initialWords,
  initialBinaryBytes,
}: {
  initialWords?: DictionaryWord[];
  initialBinaryBytes?: Uint8Array;
}) {
  const [words, setWords] = useState<DictionaryWord[] | null>(
    initialWords ?? null,
  );
  const [binaryBytes, setBinaryBytes] = useState<Uint8Array | null>(
    initialBinaryBytes ?? null,
  );
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialWords) return;
    let cancelled = false;
    Promise.all([
      fetchDictionary(),
      fetchBinaryIndex().catch(() => null),
    ])
      .then(([loadedWords, loadedBinary]) => {
        if (!cancelled) {
          setBinaryBytes(loadedBinary);
          setWords(loadedWords);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Nepavyko įkelti žodyno.',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialWords]);

  const binaryIndex: BinarySearchIndex | null = useMemo(() => {
    if (!words || !binaryBytes) return null;
    try {
      const binary = openBinaryIndex(binaryBytes);
      if (binary.header.articleCount !== words.length) return null;
      return { kind: 'binary', words, binary };
    } catch {
      return null;
    }
  }, [words, binaryBytes]);

  const trieIndex: SearchIndex | null = useMemo(() => {
    if (!words || binaryIndex) return null;
    return buildSearchIndex(words);
  }, [words, binaryIndex]);

  const headwordLookup: HeadwordLookup = useMemo(() => {
    if (!words) return new Map();
    return buildHeadwordLookup(words);
  }, [words]);

  const trimmedQuery = query.trim();
  const deferredQuery = useDeferredValue(trimmedQuery);
  const displayedQuery = trimmedQuery ? deferredQuery : '';
  const isResultsStale = displayedQuery !== trimmedQuery;
  const prevDisplayedQueryRef = useRef(displayedQuery);

  useLayoutEffect(() => {
    if (prevDisplayedQueryRef.current === displayedQuery) return;
    prevDisplayedQueryRef.current = displayedQuery;
    window.scrollTo(0, 0);
  }, [displayedQuery]);

  const results: SearchResult[] = useMemo(() => {
    if (!displayedQuery || !words || words.length === 0) return [];
    if (binaryIndex) return searchBinaryIndexDetailed(binaryIndex, displayedQuery);
    return trieIndex
      ? searchDictionary(trieIndex, displayedQuery).map((word) => ({
          word,
          isHeadwordMatch: true,
          grammarId: 0,
          sourceMask: 0,
        }))
      : [];
  }, [words, binaryIndex, trieIndex, displayedQuery]);

  const enabledLetters = useMemo(() => {
    if (binaryIndex) return getAvailableNextLettersBinary(binaryIndex, query);
    return trieIndex ? getAvailableNextLetters(trieIndex, query) : new Set<string>();
  }, [binaryIndex, trieIndex, query]);

  const enabledDiacritics = useMemo(() => {
    if (binaryIndex) return getAvailableDiacriticsBinary(binaryIndex, query);
    return trieIndex ? getAvailableDiacritics(trieIndex, query) : new Set<string>();
  }, [binaryIndex, trieIndex, query]);

  const visibleResults = results.slice(0, visibleCount);
  const remaining = Math.max(0, results.length - visibleCount);

  const handleQueryChange = (value: string) => {
    setQuery(value);
    setVisibleCount(PAGE_SIZE);
  };

  const blurSearchInput = () => {
    if (document.activeElement === searchInputRef.current) {
      searchInputRef.current?.blur();
    }
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <div className="search-box">
            <label htmlFor="dict-search" className="sr-only">
              Paieška žodyne
            </label>
            <input
              ref={searchInputRef}
              id="dict-search"
              type="search"
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
              placeholder="Ieškoti graikiško žodžio arba formos…"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={!words && !error}
            />
            {query && (
              <div className="search-actions">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => handleQueryChange('')}
                  aria-label="Išvalyti paiešką"
                >
                  ×
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className={displayedQuery ? 'app-main' : 'app-main app-main--home'}>
        {error && (
          <div className="status-card status-error" role="alert">
            {error}
          </div>
        )}

        {!words && !error && (
          <div className="status-card" role="status">
            Kraunamas žodynas…
          </div>
        )}

        {words && !displayedQuery && (
          <section className="home-card">
            <h1>Senovės graikų–lietuvių žodynas</h1>
            <p>
              Įveskite graikišką antraštinį žodį arba jo gramatinę formą
              (galima rašyti ir be diakritinių ženklų, pvz.,{' '}
              <span className="greek-sample">λεγω</span> arba{' '}
              <span className="greek-sample">ειπον</span>).
            </p>
            <p className="home-meta">
              Iš viso žodyne:{' '}
              <strong>{words.length.toLocaleString('lt-LT')}</strong>{' '}
              {formatLtPlural(
                words.length,
                'antraštinis žodis',
                'antraštiniai žodžiai',
                'antraštinių žodžių',
              )}
              {binaryIndex && (
                <>
                  {' '}
                  ir{' '}
                  <strong>
                    {binaryIndex.binary.header.wordCount.toLocaleString('lt-LT')}
                  </strong>{' '}
                  {formatLtPlural(
                    binaryIndex.binary.header.wordCount,
                    'forma',
                    'formos',
                    'formų',
                  )}
                </>
              )}
              .
            </p>
            <p className="home-attribution">
              Alternatyvi programėlė žodyno, prieinamo{' '}
              <a
                href="https://ekalba.lt/graiku-lietuviu-kalbu-zodynas/"
                target="_blank"
                rel="noreferrer"
              >
                ekalba.lt
              </a>
              , kurio originalą parengė Mindaugas Strockis, Inga Šedbaraitė ir kt.
              (VU Filologijos fakultetas). Morfologinių formų indeksas parengtas pagal{' '}
              <a
                href="https://figshare.com/articles/dataset/The_Diorisis_Ancient_Greek_Corpus/6187256"
                target="_blank"
                rel="noreferrer"
              >
                Diorisis Ancient Greek Corpus
              </a>{' '}
              (CC BY 4.0).
            </p>
            <button
              type="button"
              className="home-install"
              aria-haspopup="dialog"
            >
              Įdiegti programėlę
            </button>
          </section>
        )}

        {words && displayedQuery && (
          <section
            className={
              isResultsStale
                ? 'results-section results-section--stale'
                : 'results-section'
            }
            aria-live="polite"
            aria-busy={isResultsStale}
          >
            <p className="results-summary">
              Rasta atitikmenų: <strong>{results.length}</strong>
            </p>

            {results.length === 0 ? (
              <div className="status-card">
                Pagal užklausą „{displayedQuery}“ nieko nerasta.
              </div>
            ) : (
              <ul className="results-list">
                {visibleResults.map((item) => {
                  const { word } = item;
                  const isHomonym = word.entries.length > 1;
                  const matchedForm =
                    !item.isHeadwordMatch && binaryIndex
                      ? resolveMatchedForm(binaryIndex, item)
                      : undefined;
                  const grammarFeatures =
                    !item.isHeadwordMatch && binaryIndex && item.grammarId > 0
                      ? decodeGrammar(binaryIndex.binary.grammarAt(item.grammarId))
                      : null;
                  const grammarLabel = grammarFeatures
                    ? formatGrammarLt(grammarFeatures)
                    : '';
                  const grammarFull = grammarFeatures
                    ? formatGrammarLtFull(grammarFeatures)
                    : '';
                  return (
                    <li key={word.headword} className="entry-item">
                      {word.entries.map((entry, idx) => (
                        <article
                          key={`${word.headword}-${idx}`}
                          className={
                            idx > 0 ? 'sub-entry sub-entry-divider' : 'sub-entry'
                          }
                        >
                          <div className="entry-head">
                            {idx === 0 && matchedForm && (
                              <span className="matched-form-prefix">
                                <span className="matched-form">{matchedForm}</span>
                                {grammarLabel && (
                                  <>
                                    {' '}
                                    <span className="matched-grammar">
                                      <Acronym text={grammarLabel} title={grammarFull} />
                                    </span>
                                  </>
                                )}
                                <span className="matched-arrow" aria-hidden="true">
                                  {' → '}
                                </span>
                              </span>
                            )}
                            <span className="headword">
                              {word.headword}
                              {isHomonym && (
                                <sup className="homonym-num">{idx + 1}</sup>
                              )}
                            </span>
                            {entry.grammar && (
                              <span className="entry-grammar">
                                {' '}
                                <RichText html={entry.grammar} />
                              </span>
                            )}
                          </div>
                          {entry.description && (
                            <div className="entry-description">
                              <RichText html={entry.description} />
                            </div>
                          )}
                          <EmbeddedCrossReferences
                            description={entry.description}
                            sourceHeadword={word.headword}
                            lookup={headwordLookup}
                            visited={new Set()}
                            depth={0}
                          />
                        </article>
                      ))}
                    </li>
                  );
                })}
              </ul>
            )}

            {remaining > 0 && (
              <div className="load-more-wrap">
                <button
                  type="button"
                  className="load-more-btn"
                  onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                >
                  Rodyti daugiau (dar {remaining})
                </button>
              </div>
            )}
          </section>
        )}
      </main>

      <div
        className="keyboard-dock"
        onPointerDown={blurSearchInput}
        onClick={blurSearchInput}
      >
        <GreekKeyboard
          enabledLetters={enabledLetters}
          enabledDiacritics={enabledDiacritics}
          canBackspace={query.length > 0}
          onAppend={(letter) => handleQueryChange(query + letter)}
          onAddDiacritic={(mark) => {
            const units = splitGreekUnits(query);
            if (units.length === 0) return;
            const lastComposed = (units[units.length - 1] + mark).normalize('NFC');
            handleQueryChange(units.slice(0, -1).join('') + lastComposed);
          }}
          onBackspace={() => {
            const units = splitGreekUnits(query);
            handleQueryChange(units.slice(0, -1).join(''));
          }}
        />
      </div>
      <InstallHelp />
    </div>
  );
}

export default App;
