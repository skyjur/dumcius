import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RichText } from './RichText';

describe('RichText', () => {
  it('renders plain text and formatted tags without DOMParser', () => {
    const parserSpy = vi.spyOn(DOMParser.prototype, 'parseFromString');
    const { container } = render(
      <RichText html='<b>1.</b> <span class="r1">reikšmė</span> <i>(pvz.)</i> <span class="r2">kita</span>' />,
    );

    expect(parserSpy).not.toHaveBeenCalled();
    expect(container.querySelector('strong')?.textContent).toBe('1.');
    expect(container.querySelector('span.r1')?.textContent).toBe('reikšmė');
    expect(container.querySelector('em')?.textContent).toBe('(pvz.)');
    expect(container.querySelector('span.r2')?.textContent).toBe('kita');
    parserSpy.mockRestore();
  });

  it('drops unsafe classes and unwraps unknown or stray tags', () => {
    const { container } = render(
      <RichText html='<span class="evil">a</span> <sv>b' />,
    );

    const span = container.querySelector('span');
    expect(span?.textContent).toBe('a');
    expect(span?.className).toBe('');
    expect(container.querySelector('sv')).toBeNull();
    expect(container.textContent).toBe('a b');
  });

  it('renders acronym popovers on click', () => {
    render(
      <RichText html='<acronym title="aoristus, įvykio laikas">aor.</acronym>' />,
    );

    const abbr = screen.getByText('aor.');
    expect(abbr.tagName).toBe('ABBR');
    expect(abbr.getAttribute('title')).toBe('aoristus, įvykio laikas');

    fireEvent.click(abbr);
    expect(screen.getByText('aoristus, įvykio laikas')).toBeInTheDocument();

    fireEvent.blur(abbr);
    expect(screen.queryByText('aoristus, įvykio laikas')).not.toBeInTheDocument();
  });

  it('handles nested tags, mismatched closing tags, and HTML entities', () => {
    const { container } = render(
      <RichText html={'<strong>a <em>b</strong> c &amp; &lt;d&gt;'} />,
    );

    expect(container.querySelector('strong')?.textContent).toBe('a b');
    expect(container.querySelector('em')?.textContent).toBe('b');
    expect(container.textContent).toBe('a b c & <d>');
  });
});
