import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarkdownView } from './markdown-view';

describe('MarkdownView', () => {
  it('renders GFM tables while removing scripts and unsafe links', async () => {
    const { container } = render(<MarkdownView source={'| Cột | Giá trị |\n| --- | --- |\n| A | 1 |\n\n![Minh họa](https://example.test/demo.png)\n\n<script>window.hacked = true</script>\n\n[Nhấn](javascript:alert(1))'} />);
    await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
    expect(screen.getByText('Giá trị')).toBeTruthy();
    const img = container.querySelector('img');
    expect(img?.getAttribute('loading')).toBe('lazy');
    expect(img?.getAttribute('decoding')).toBe('async');
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('a')?.getAttribute('href') ?? '').not.toMatch(/^javascript:/i);
  });

  it('renders LaTeX formulas written with $...$, $$...$$ or inside inline code', async () => {
    const { container } = render(
      <MarkdownView source={'Diện tích $S = \\pi R^2$.\n\n$$V = \\frac{4}{3}\\pi R^3$$\n\nThể tích: `V = \\frac{4}{3}\\pi R^3`'} />,
    );
    await waitFor(() => expect(container.querySelectorAll('.katex').length).toBe(3));
    expect(container.querySelector('.katex-display')).not.toBeNull();
    expect(container.textContent).not.toContain('\\frac');
  });

  it('keeps ordinary inline code and dollar amounts untouched', async () => {
    const { container } = render(<MarkdownView source={'Dùng `print("a\\n")` và `round(x, 2)`; giá $5 và $10.'} />);
    await waitFor(() => expect(container.querySelectorAll('code').length).toBe(2));
    expect(container.querySelector('.katex')).toBeNull();
    expect(container.textContent).toContain('$5 và $10');
  });
});
