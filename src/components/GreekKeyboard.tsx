import type { ReactNode } from 'react';

const GREEK_ROWS: string[][] = [
  ['ς', 'ε', 'ρ', 'τ', 'υ', 'θ', 'ι', 'ο', 'π'],
  ['α', 'σ', 'δ', 'φ', 'γ', 'η', 'ξ', 'κ', 'λ'],
  ['ζ', 'χ', 'ψ', 'ω', 'β', 'ν', 'μ'],
];

const GREEK_DIACRITICS: { mark: string; label: string; icon: ReactNode }[] = [
  {
    mark: '\u0313',
    label: 'Švelnusis alsavimas',
    icon: (
      <path
        d="M9.5 6.5c3.4.5 5.2 2.8 5.2 5.5s-1.8 5-5.2 5.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    ),
  },
  {
    mark: '\u0314',
    label: 'Šiurkštusis alsavimas',
    icon: (
      <path
        d="M14.5 6.5c-3.4.5-5.2 2.8-5.2 5.5s1.8 5 5.2 5.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    ),
  },
  {
    mark: '\u0301',
    label: 'Dešininis kirtis',
    icon: (
      <path
        d="M15.5 6L8.5 18"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    ),
  },
  {
    mark: '\u0300',
    label: 'Kairinis kirtis',
    icon: (
      <path
        d="M8.5 6l7 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    ),
  },
  {
    mark: '\u0342',
    label: 'Riestinis kirtis',
    icon: (
      <path
        d="M5 13.5c2-3.5 4.5-3.5 7-1.5s5 2 7-1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    ),
  },
  {
    mark: '\u0345',
    label: 'Iota subscriptum',
    icon: (
      <path
        d="M11 5.5v10.2c0 1.8 1.2 2.8 3 2.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    ),
  },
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
        {GREEK_DIACRITICS.map(({ mark, label, icon }) => (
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
              {icon}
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
