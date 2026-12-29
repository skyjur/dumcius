import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { gzipSync, strToU8 } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import App from './App';
import { decompressDictionary, type DictionaryWord } from './data/loadDictionary';

const mockWords: DictionaryWord[] = [
  {
    headword: 'λέγω',
    plain: 'λεγω',
    entries: [
      {
        grammar: '<acronym title="futurum, būsimasis laikas">fut.</acronym> λέξω',
        description: '<span class="r1">1.</span> kalbėti',
      },
      {
        grammar: '<acronym title="futurum, būsimasis laikas">fut.</acronym> λέξω',
        description: '<span class="r1">1.</span> rinkti',
      },
    ],
  },
  {
    headword: 'λόγος',
    plain: 'λογος',
    entries: [{ grammar: 'ὁ', description: 'žodis, šneka' }],
  },
];

function buildBinaryIndexFixture(words: DictionaryWord[]): Uint8Array {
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

describe('App', () => {
  it('renders Lithuanian home card and attribution when search is empty', () => {
    render(<App initialWords={mockWords} />);
    expect(
      screen.getByRole('heading', { level: 1, name: /Senovės graikų–lietuvių žodynas/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Mindaugas Strockis/i)).toBeInTheDocument();
    expect(screen.getByText(/Iš viso žodyne:/i)).toHaveTextContent(
      'Iš viso žodyne: 2 antraštiniai žodžiai.',
    );
  });

  it('shows indexed morphological forms count on home card when binary index is loaded', () => {
    const wordsWithForms: DictionaryWord[] = [
      {
        headword: 'λέγω',
        plain: 'λεγω',
        forms: ['εἶπον', 'λέξω'],
        entries: [{ grammar: 'aor. εἶπον, fut. λέξω', description: 'kalbėti' }],
      },
      {
        headword: 'λόγος',
        plain: 'λογος',
        forms: [],
        entries: [{ grammar: 'ὁ', description: 'žodis, šneka' }],
      },
    ];
    const binaryBytes = buildBinaryIndexFixture(wordsWithForms);
    render(<App initialWords={wordsWithForms} initialBinaryBytes={binaryBytes} />);
    expect(screen.getByText(/Iš viso žodyne:/i)).toHaveTextContent(
      'Iš viso žodyne: 2 antraštiniai žodžiai ir 4 formos.',
    );
  });

  it('displays homonyms with superscript numbers and toggles acronym popover', () => {
    render(<App initialWords={mockWords} />);
    const input = screen.getByLabelText('Paieška žodyne');
    fireEvent.change(input, { target: { value: 'λεγω' } });

    expect(screen.getByText('kalbėti')).toBeInTheDocument();
    expect(screen.getByText('rinkti')).toBeInTheDocument();
    expect(screen.getByText('1', { selector: 'sup' })).toBeInTheDocument();
    expect(screen.getByText('2', { selector: 'sup' })).toBeInTheDocument();

    const abbr = screen.getAllByText('fut.')[0];
    fireEvent.click(abbr);
    expect(screen.getByText('futurum, būsimasis laikas')).toBeInTheDocument();
  });

  it('paginates results at 20 items with Rodyti daugiau button', () => {
    const manyWords: DictionaryWord[] = Array.from({ length: 25 }, (_, i) => ({
      headword: `αβγ${i}`,
      plain: `αβγ${i}`,
      entries: [{ description: `reikšmė ${i}` }],
    }));

    render(<App initialWords={manyWords} />);
    fireEvent.change(screen.getByLabelText('Paieška žodyne'), {
      target: { value: 'αβγ' },
    });

    expect(screen.getByText(/Rasta atitikmenų:/i)).toHaveTextContent('25');
    expect(screen.getAllByRole('listitem')).toHaveLength(20);

    const loadMoreBtn = screen.getByRole('button', { name: /Rodyti daugiau \(dar 5\)/i });
    fireEvent.click(loadMoreBtn);
    expect(screen.getAllByRole('listitem')).toHaveLength(25);
  });

  it('appends letters from Greek keyboard, disables dead-end keys, and supports backspace', () => {
    render(<App initialWords={mockWords} />);
    const input = screen.getByLabelText('Paieška žodyne') as HTMLInputElement;

    const lambdaKey = screen.getByRole('button', { name: 'λ' });
    const alphaKey = screen.getByRole('button', { name: 'α' });
    const backspaceKey = screen.getByRole('button', {
      name: 'Ištrinti paskutinę raidę',
    });

    expect(lambdaKey).toBeEnabled();
    expect(alphaKey).toBeDisabled();
    expect(backspaceKey).toBeDisabled();

    fireEvent.click(lambdaKey);
    expect(input.value).toBe('λ');
    expect(backspaceKey).toBeEnabled();

    // After 'λ', 'ε' (λέγω, λέξω) and 'ο' (λόγος) are enabled; 'α' stays disabled
    expect(screen.getByRole('button', { name: 'ε' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'ο' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'α' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'ε' }));
    expect(input.value).toBe('λε');
    expect(screen.getByText('kalbėti')).toBeInTheDocument();

    fireEvent.click(backspaceKey);
    expect(input.value).toBe('λ');
  });

  it('keeps diacritic keys visible, disables unavailable ones, and composes diacritics onto last letter', () => {
    const wordsWithDiacritics: DictionaryWord[] = [
      ...mockWords,
      {
        headword: 'ὼς',
        plain: 'ως',
        entries: [{ description: 'taip' }],
      },
      {
        headword: 'ῲ',
        plain: 'ω',
        entries: [{ description: 'kuriam' }],
      },
    ];
    render(<App initialWords={wordsWithDiacritics} />);
    const input = screen.getByLabelText('Paieška žodyne') as HTMLInputElement;

    const graveBtn = screen.getByRole('button', { name: 'Kairinis kirtis' });
    const iotaSubBtn = screen.getByRole('button', { name: 'Iota subscriptum' });
    const acuteBtn = screen.getByRole('button', { name: 'Dešininis kirtis' });

    expect(graveBtn).toBeDisabled();
    expect(iotaSubBtn).toBeDisabled();
    expect(acuteBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'ω' }));
    expect(input.value).toBe('ω');
    expect(graveBtn).toBeEnabled();
    expect(iotaSubBtn).toBeEnabled();
    expect(acuteBtn).toBeDisabled();

    fireEvent.click(graveBtn);
    expect(input.value).toBe('ὼ');
    expect(screen.getByText('taip')).toBeInTheDocument();
    expect(screen.getByText('kuriam')).toBeInTheDocument();
    expect(graveBtn).toBeDisabled();
    expect(iotaSubBtn).toBeEnabled();

    fireEvent.click(iotaSubBtn);
    expect(input.value).toBe('ῲ');
    expect(screen.queryByText('taip')).not.toBeInTheDocument();
    expect(screen.getByText('kuriam')).toBeInTheDocument();
    expect(iotaSubBtn).toBeDisabled();
  });

  it('renders install button on home card and opens installation guide dialog', () => {
    render(<App initialWords={mockWords} />);
    const installBtn = screen.getByRole('button', { name: 'Įdiegti programėlę' });
    expect(installBtn).toBeInTheDocument();

    fireEvent.click(installBtn);
    const dialog = document.querySelector('dialog.pwa-help') as HTMLDialogElement | null;
    expect(dialog).not.toBeNull();
    expect(dialog?.hasAttribute('open')).toBe(true);
    expect(screen.getByLabelText(/^(Operacinė sistema|Operating system)$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^(Naršyklė|Browser)$/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^(Kalba|Language)$/i), {
      target: { value: 'lt' },
    });
    expect(screen.getByLabelText('Operacinė sistema')).toBeInTheDocument();
  });

  it('embeds cross-referenced entries under = target definitions without looping on cycles', () => {
    const crossRefWords: DictionaryWord[] = [
      {
        headword: 'βιός',
        plain: 'βιος',
        entries: [{ grammar: 'ὁ', description: '= <b>τόξον</b>' }],
      },
      {
        headword: 'τόξον',
        plain: 'τοξον',
        entries: [{ grammar: 'τό', description: 'lankas' }],
      },
      {
        headword: 'πέτρινος',
        plain: 'πετρινος',
        entries: [{ description: '= <b>πετρήεις</b>' }],
      },
      {
        headword: 'πετρήεις',
        plain: 'πετρηεις',
        entries: [{ description: '= <b>πέτρινος</b> uolotas' }],
      },
    ];

    render(<App initialWords={crossRefWords} />);
    const input = screen.getByLabelText('Paieška žodyne');
    fireEvent.change(input, { target: { value: 'βιός' } });

    const embedded = document.querySelector('.cross-ref-list');
    expect(embedded).not.toBeNull();
    expect(embedded).toHaveTextContent('τόξον');
    expect(embedded).toHaveTextContent('lankas');

    fireEvent.change(input, { target: { value: 'πέτρινος' } });
    const cycleEmbedded = document.querySelector('.cross-ref-list');
    expect(cycleEmbedded).not.toBeNull();
    expect(cycleEmbedded).toHaveTextContent('πετρήεις');
    expect(cycleEmbedded).toHaveTextContent('uolotas');
  });

  it('removes focus from search input when clicking on the Greek keyboard', () => {
    render(<App initialWords={mockWords} />);
    const input = screen.getByLabelText('Paieška žodyne') as HTMLInputElement;
    const lambdaKey = screen.getByRole('button', { name: 'λ' });

    input.focus();
    expect(input).toHaveFocus();

    const mouseDownEvent = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    lambdaKey.dispatchEvent(mouseDownEvent);
    expect(mouseDownEvent.defaultPrevented).toBe(false);

    fireEvent.click(lambdaKey);
    expect(input).not.toHaveFocus();
    expect(input.value).toBe('λ');

    input.focus();
    expect(input).toHaveFocus();

    const keyboard = screen.getByRole('group', { name: 'Graikiška klaviatūra' });
    fireEvent.click(keyboard);
    expect(input).not.toHaveFocus();
  });

  it('resets scroll position when the query changes but not on mount or pagination', () => {
    const manyWords: DictionaryWord[] = Array.from({ length: 25 }, (_, i) => ({
      headword: `οἶδ${i}`,
      plain: `οιδ${i}`,
      entries: [{ description: `reikšmė ${i}` }],
    }));
    manyWords.push({
      headword: 'οἶδα',
      plain: 'οιδα',
      entries: [{ description: 'žinau' }],
    });

    const scrollToSpy = vi.spyOn(window, 'scrollTo');
    try {
      render(<App initialWords={manyWords} />);
      expect(scrollToSpy).not.toHaveBeenCalled();

      const input = screen.getByLabelText('Paieška žodyne');
      fireEvent.change(input, { target: { value: 'οἶδ' } });
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenLastCalledWith(0, 0);

      fireEvent.click(screen.getByRole('button', { name: /Rodyti daugiau/i }));
      expect(scrollToSpy).toHaveBeenCalledTimes(1);

      fireEvent.change(input, { target: { value: 'οἶδα' } });
      expect(scrollToSpy).toHaveBeenCalledTimes(2);
      expect(scrollToSpy).toHaveBeenLastCalledWith(0, 0);

      fireEvent.click(
        screen.getByRole('button', { name: 'Ištrinti paskutinę raidę' }),
      );
      expect(scrollToSpy).toHaveBeenCalledTimes(3);
      expect(scrollToSpy).toHaveBeenLastCalledWith(0, 0);

      fireEvent.click(screen.getByRole('button', { name: 'Išvalyti paiešką' }));
      expect(scrollToSpy).toHaveBeenCalledTimes(4);
      expect(scrollToSpy).toHaveBeenLastCalledWith(0, 0);
    } finally {
      scrollToSpy.mockRestore();
    }
  });

  it('enables all Greek letter and diacritic keys when enableAll is true', async () => {
    const { GreekKeyboard } = await import('./components/GreekKeyboard');
    render(
      <GreekKeyboard
        enabledLetters={new Set()}
        enabledDiacritics={new Set()}
        enableAll
        canBackspace={false}
        onAppend={() => {}}
        onAddDiacritic={() => {}}
        onBackspace={() => {}}
      />,
    );

    expect(screen.getByRole('button', { name: 'α' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'λ' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Dešininis kirtis' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Iota subscriptum' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Ištrinti paskutinę raidę' })).toBeDisabled();
  });
});

describe('decompressDictionary', () => {
  it('decompresses gzipped dictionary JSON', () => {
    const compressed = gzipSync(strToU8(JSON.stringify(mockWords)));
    expect(decompressDictionary(compressed)).toEqual(mockWords);
  });
});
