import { fireEvent, render, screen } from '@testing-library/react';
import { gzipSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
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

describe('App', () => {
  it('renders Lithuanian home card and attribution when search is empty', () => {
    render(<App initialWords={mockWords} />);
    expect(
      screen.getByRole('heading', { level: 1, name: /Senovės graikų–lietuvių žodynas/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Mindaugas Strockis/i)).toBeInTheDocument();
    expect(screen.getByText(/antraštinių žodžių/i)).toBeInTheDocument();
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

  it('shows diacritic narrowing options above keyboard and narrows results on click', () => {
    const wordsWithDiacritics: DictionaryWord[] = [
      ...mockWords,
      {
        headword: 'ὠθέω',
        plain: 'ωθεω',
        entries: [{ description: 'stumti' }],
      },
      {
        headword: 'ὡραῖος',
        plain: 'ωραιος',
        entries: [{ description: 'gražus' }],
      },
    ];
    render(<App initialWords={wordsWithDiacritics} />);
    const input = screen.getByLabelText('Paieška žodyne') as HTMLInputElement;

    expect(
      screen.queryByRole('group', { name: 'Diakritiniai ženklai' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'ω' }));
    expect(input.value).toBe('ω');
    expect(screen.getByText('stumti')).toBeInTheDocument();
    expect(screen.getByText('gražus')).toBeInTheDocument();

    const diacriticGroup = screen.getByRole('group', {
      name: 'Diakritiniai ženklai',
    });
    expect(diacriticGroup).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'ὠ' }));
    expect(input.value).toBe('ὠ');
    expect(screen.getByText('stumti')).toBeInTheDocument();
    expect(screen.queryByText('gražus')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('group', { name: 'Diakritiniai ženklai' }),
    ).not.toBeInTheDocument();
  });
});

describe('decompressDictionary', () => {
  it('decompresses gzipped dictionary JSON', () => {
    const compressed = gzipSync(strToU8(JSON.stringify(mockWords)));
    expect(decompressDictionary(compressed)).toEqual(mockWords);
  });
});
