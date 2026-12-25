const GREEK_ROWS: string[][] = [
  ['ς', 'ε', 'ρ', 'τ', 'υ', 'θ', 'ι', 'ο', 'π'],
  ['α', 'σ', 'δ', 'φ', 'γ', 'η', 'ξ', 'κ', 'λ'],
  ['ζ', 'χ', 'ψ', 'ω', 'β', 'ν', 'μ'],
];

const GREEK_DIACRITICS: {
  mark: string;
  glyph: string;
  y: number;
  label: string;
}[] = [
  { mark: '\u0313', glyph: '᾿', y: 26, label: 'Švelnusis alsavimas' },
  { mark: '\u0314', glyph: '῾', y: 26, label: 'Šiurkštusis alsavimas' },
  { mark: '\u0301', glyph: '΄', y: 26, label: 'Dešininis kirtis' },
  { mark: '\u0300', glyph: '`', y: 26, label: 'Kairinis kirtis' },
  { mark: '\u0342', glyph: '῀', y: 26, label: 'Riestinis kirtis' },
  { mark: '\u0345', glyph: 'ͺ', y: 10, label: 'Iota subscriptum' },
];

interface GreekKeyboardProps {
  enabledLetters: Set<string>;
  enabledDiacritics?: Set<string>;
  canBackspace: boolean;
  onAppend: (letter: string) => void;
  onAddDiacritic?: (mark: string) => void;
  onBackspace: () => void;
}

export function GreekKeyboard({
  enabledLetters,
  enabledDiacritics = new Set(),
  canBackspace,
  onAppend,
  onAddDiacritic,
  onBackspace,
}: GreekKeyboardProps) {
  return (
    <div
      className="greek-keyboard"
      role="group"
      aria-label="Graikiška klaviatūra"
    >
      <div
        className="kb-row kb-diacritic-row"
        role="group"
        aria-label="Diakritiniai ženklai"
      >
        {GREEK_DIACRITICS.map(({ mark, glyph, y, label }) => (
          <button
            key={mark}
            type="button"
            className="kb-key kb-diacritic-key"
            disabled={!enabledDiacritics.has(mark)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onAddDiacritic?.(mark)}
            aria-label={label}
            title={label}
          >
            <svg
              className="kb-diacritic-svg"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <text
                x="12"
                y={y}
                textAnchor="middle"
                className="kb-diacritic-glyph"
              >
                {glyph}
              </text>
            </svg>
          </button>
        ))}
      </div>
      {GREEK_ROWS.map((row, rowIdx) => {
        const isLastRow = rowIdx === GREEK_ROWS.length - 1;
        return (
          <div key={rowIdx} className="kb-row">
            {row.map((letter) => {
              const isEnabled = enabledLetters.has(letter);
              return (
                <button
                  key={letter}
                  type="button"
                  className="kb-key"
                  disabled={!isEnabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onAppend(letter)}
                >
                  {letter}
                </button>
              );
            })}
            {isLastRow && (
              <button
                type="button"
                className="kb-key kb-action kb-backspace"
                disabled={!canBackspace}
                onMouseDown={(e) => e.preventDefault()}
                onClick={onBackspace}
                aria-label="Ištrinti paskutinę raidę"
              >
                ⌫
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
