const GREEK_ROWS: string[][] = [
  ['ς', 'ε', 'ρ', 'τ', 'υ', 'θ', 'ι', 'ο', 'π'],
  ['α', 'σ', 'δ', 'φ', 'γ', 'η', 'ξ', 'κ', 'λ'],
  ['ζ', 'χ', 'ψ', 'ω', 'β', 'ν', 'μ'],
];

const GREEK_DIACRITICS: { mark: string; display: string; label: string }[] = [
  { mark: '\u0313', display: '◌\u0313', label: 'Švelnusis alsavimas' },
  { mark: '\u0314', display: '◌\u0314', label: 'Šiurkštusis alsavimas' },
  { mark: '\u0301', display: '◌\u0301', label: 'Dešininis kirtis' },
  { mark: '\u0300', display: '◌\u0300', label: 'Kairinis kirtis' },
  { mark: '\u0342', display: '◌\u0342', label: 'Riestinis kirtis' },
  { mark: '\u0345', display: '◌\u0345', label: 'Iota subscriptum' },
  { mark: '\u0308', display: '◌\u0308', label: 'Dierezė' },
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
        {GREEK_DIACRITICS.map(({ mark, display, label }) => (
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
            {display}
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
