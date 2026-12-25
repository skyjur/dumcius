const GREEK_ROWS: string[][] = [
  ['ς', 'ε', 'ρ', 'τ', 'υ', 'θ', 'ι', 'ο', 'π'],
  ['α', 'σ', 'δ', 'φ', 'γ', 'η', 'ξ', 'κ', 'λ'],
  ['ζ', 'χ', 'ψ', 'ω', 'β', 'ν', 'μ'],
];

interface GreekKeyboardProps {
  enabledLetters: Set<string>;
  canBackspace: boolean;
  onAppend: (letter: string) => void;
  onBackspace: () => void;
  onHide?: () => void;
}

export function GreekKeyboard({
  enabledLetters,
  canBackspace,
  onAppend,
  onBackspace,
  onHide,
}: GreekKeyboardProps) {
  return (
    <div
      className="greek-keyboard"
      role="group"
      aria-label="Graikiška klaviatūra"
    >
      {GREEK_ROWS.map((row, rowIdx) => {
        const isLastRow = rowIdx === GREEK_ROWS.length - 1;
        return (
          <div key={rowIdx} className="kb-row">
            {isLastRow && onHide && (
              <button
                type="button"
                className="kb-key kb-action"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onHide}
                aria-label="Slėpti klaviatūrą"
                title="Slėpti klaviatūrą"
              >
                ⌄
              </button>
            )}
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
