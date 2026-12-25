import { render, screen } from '@testing-library/react';
import { gzipSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import App from './App';
import { decompressDictionary } from './data/loadDictionary';

describe('App', () => {
  it('renders Lithuanian title and attribution', () => {
    render(<App />);
    expect(
      screen.getByRole('heading', { level: 1, name: /Senovės graikų–lietuvių žodynas/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Mindaugas Strockis/i)).toBeInTheDocument();
  });
});

describe('decompressDictionary', () => {
  it('decompresses gzipped dictionary JSON', () => {
    const sample = [
      {
        headword: 'λόγος',
        plain: 'λογος',
        entries: [{ grammar: 'ὁ', description: 'žodis, šneka' }],
      },
    ];
    const compressed = gzipSync(strToU8(JSON.stringify(sample)));
    const result = decompressDictionary(compressed);
    expect(result).toEqual(sample);
  });
});
