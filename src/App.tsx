import { useEffect, useMemo, useState } from 'react';
import { GreekKeyboard } from './components/GreekKeyboard';
import { RichText } from './components/RichText';
import { fetchDictionary, type DictionaryWord } from './data/loadDictionary';
import {
  buildSearchIndex,
  getAvailableNextLetters,
  searchDictionary,
  type IndexedWord,
} from './search/searchDictionary';

const PAGE_SIZE = 20;

export function App({ initialWords }: { initialWords?: DictionaryWord[] }) {
  const [words, setWords] = useState<DictionaryWord[] | null>(
    initialWords ?? null,
  );
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [showKeyboard, setShowKeyboard] = useState(true);

  useEffect(() => {
    if (initialWords) return;
    let cancelled = false;
    fetchDictionary()
      .then((loaded) => {
        if (!cancelled) setWords(loaded);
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

  const index: IndexedWord[] = useMemo(
    () => (words ? buildSearchIndex(words) : []),
    [words],
  );

  const trimmedQuery = query.trim();

  const results = useMemo(() => {
    if (!trimmedQuery || index.length === 0) return [];
    return searchDictionary(index, trimmedQuery);
  }, [index, trimmedQuery]);

  const enabledLetters = useMemo(
    () => getAvailableNextLetters(index, query),
    [index, query],
  );

  const visibleResults = results.slice(0, visibleCount);
  const remaining = Math.max(0, results.length - visibleCount);

  const handleQueryChange = (value: string) => {
    setQuery(value);
    setVisibleCount(PAGE_SIZE);
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <h1>Senovės graikų–lietuvių žodynas</h1>
          <div className="search-box">
            <label htmlFor="dict-search" className="sr-only">
              Paieška žodyne
            </label>
            <input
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
            <div className="search-actions">
              {query && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => handleQueryChange('')}
                  aria-label="Išvalyti paiešką"
                >
                  ×
                </button>
              )}
              <button
                type="button"
                className={`icon-btn kb-toggle${showKeyboard ? ' active' : ''}`}
                onClick={() => setShowKeyboard((s) => !s)}
                aria-label="Rodyti arba slėpti graikišką klaviatūrą"
                aria-pressed={showKeyboard}
                title="Graikiška klaviatūra"
              >
                ⌨
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className={trimmedQuery ? 'app-main' : 'app-main app-main--home'}>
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

        {words && !trimmedQuery && (
          <section className="home-card">
            <h2>Senovės graikų–lietuvių žodynas</h2>
            <p>
              Įveskite graikišką antraštinį žodį arba jo gramatinę formą
              (galima rašyti ir be diakritinių ženklų, pvz.,{' '}
              <span className="greek-sample">λεγω</span> arba{' '}
              <span className="greek-sample">ειπον</span>).
            </p>
            <p className="home-meta">
              Iš viso žodyne: <strong>{words.length.toLocaleString('lt-LT')}</strong>{' '}
              antraštinių žodžių.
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
              (VU Filologijos fakultetas).
            </p>
          </section>
        )}

        {words && trimmedQuery && (
          <section aria-live="polite">
            <p className="results-summary">
              Rasta atitikmenų: <strong>{results.length}</strong>
            </p>

            {results.length === 0 ? (
              <div className="status-card">
                Pagal užklausą „{trimmedQuery}“ nieko nerasta.
              </div>
            ) : (
              <ul className="results-list">
                {visibleResults.map((word) => {
                  const isHomonym = word.entries.length > 1;
                  return (
                    <li key={word.headword} className="entry-card">
                      {word.entries.map((entry, idx) => (
                        <article
                          key={`${word.headword}-${idx}`}
                          className={
                            idx > 0 ? 'sub-entry sub-entry-divider' : 'sub-entry'
                          }
                        >
                          <div className="entry-head">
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

      {showKeyboard && (
        <div className="keyboard-dock">
          <GreekKeyboard
            enabledLetters={enabledLetters}
            canBackspace={query.length > 0}
            onAppend={(letter) => handleQueryChange(query + letter)}
            onBackspace={() => handleQueryChange(query.slice(0, -1))}
            onHide={() => setShowKeyboard(false)}
          />
        </div>
      )}
    </div>
  );
}

export default App;
