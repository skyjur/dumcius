const GREEK_ROWS: string[][] = [
  ['ς', 'ε', 'ρ', 'τ', 'υ', 'θ', 'ι', 'ο', 'π'],
  ['α', 'σ', 'δ', 'φ', 'γ', 'η', 'ξ', 'κ', 'λ'],
  ['ζ', 'χ', 'ψ', 'ω', 'β', 'ν', 'μ'],
];

const GREEK_DIACRITICS: {
  mark: string;
  glyph: string;
  position: 'top' | 'bottom';
  label: string;
}[] = [
  { mark: '\u0313', glyph: '᾿', position: 'top', label: 'Švelnusis alsavimas' },
  { mark: '\u0314', glyph: '῾', position: 'top', label: 'Šiurkštusis alsavimas' },
  { mark: '\u0301', glyph: '΄', position: 'top', label: 'Dešininis kirtis' },
  { mark: '\u0300', glyph: '`', position: 'top', label: 'Kairinis kirtis' },
  { mark: '\u0342', glyph: '῀', position: 'top', label: 'Riestinis kirtis' },
  { mark: '\u0345', glyph: 'ͺ', position: 'bottom', label: 'Iota subscriptum' },
];

interface GreekKeyboardProps {
  enabledLetters: Set<string>;
  enabledDiacritics?: Set<string>;
  enableAll?: boolean;
  canBackspace: boolean;
  onAppend: (letter: string) => void;
  onAddDiacritic?: (mark: string) => void;
  onBackspace: () => void;
}

export function GreekKeyboard({
  enabledLetters,
  enabledDiacritics = new Set(),
  enableAll = false,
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
        {GREEK_DIACRITICS.map(({ mark, glyph, position, label }) => (
          <button
            key={mark}
            type="button"
            className="kb-key kb-diacritic-key"
            disabled={!enableAll && !enabledDiacritics.has(mark)}
            onClick={() => onAddDiacritic?.(mark)}
            aria-label={label}
            title={label}
          >
            <span
              className={`kb-diacritic-mark kb-diacritic-mark--${position}`}
              aria-hidden="true"
            >
              {glyph}
            </span>
          </button>
        ))}
      </div>
      {GREEK_ROWS.map((row, rowIdx) => {
        const isLastRow = rowIdx === GREEK_ROWS.length - 1;
        return (
          <div key={rowIdx} className="kb-row">
            {row.map((letter) => {
              const isEnabled = enableAll || enabledLetters.has(letter);
              return (
                <button
                  key={letter}
                  type="button"
                  className="kb-key"
                  disabled={!isEnabled}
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
