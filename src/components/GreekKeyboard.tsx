const GREEK_ROWS: string[][] = [
  ['ς', 'ε', 'ρ', 'τ', 'υ', 'θ', 'ι', 'ο', 'π'],
  ['α', 'σ', 'δ', 'φ', 'γ', 'η', 'ξ', 'κ', 'λ'],
  ['ζ', 'χ', 'ψ', 'ω', 'β', 'ν', 'μ'],
];

interface GreekKeyboardProps {
  enabledLetters: Set<string>;
  diacriticVariants?: string[];
  canBackspace: boolean;
  onAppend: (letter: string) => void;
  onReplaceLast?: (letter: string) => void;
  onBackspace: () => void;
}

export function GreekKeyboard({
  enabledLetters,
  diacriticVariants = [],
  canBackspace,
  onAppend,
  onReplaceLast,
  onBackspace,
}: GreekKeyboardProps) {
  return (
    <div
      className="greek-keyboard"
      role="group"
      aria-label="Graikiška klaviatūra"
    >
      {diacriticVariants.length > 0 && onReplaceLast && (
        <div
          className="kb-row kb-diacritic-row"
          role="group"
          aria-label="Diakritiniai ženklai"
        >
          {diacriticVariants.map((variant) => (
            <button
              key={variant}
              type="button"
              className="kb-key kb-diacritic-key"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onReplaceLast(variant)}
            >
              {variant}
            </button>
          ))}
        </div>
      )}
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
