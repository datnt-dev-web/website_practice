import { afterEach, describe, expect, it } from 'vitest';
import { algorithmInputSchema } from '@starter/shared';
import { buildAlgorithmsLibrary } from '../../../../../infra/algorithms/library.mjs';
import { validateAlgorithmHtml } from './algorithm-html';

describe('bộ 5 thuật toán luồng chạy Tin học 11', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('hợp lệ theo schema, không gọi tài nguyên ngoài và chạy được các bước trong DOM', () => {
    const list = buildAlgorithmsLibrary();
    expect(list).toHaveLength(5);

    for (const item of list) {
      const parsed = algorithmInputSchema.parse(item);
      const sizeBytes = new TextEncoder().encode(parsed.htmlContent).byteLength;
      expect(validateAlgorithmHtml(parsed.fileName, sizeBytes, parsed.htmlContent)).toBeNull();
      expect(parsed.htmlContent).not.toMatch(/https?:\/\//i);

      const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(parsed.htmlContent);
      expect(scriptMatch?.[1]).toBeTruthy();

      document.body.innerHTML = parsed.htmlContent.replace(/<script>[\s\S]*?<\/script>/, '');
      const script = document.createElement('script');
      script.textContent = scriptMatch![1]!;
      document.body.appendChild(script);

      const counter = document.getElementById('step-counter');
      const codeLines = document.querySelectorAll('#code-box .code-line');
      const cells = document.querySelectorAll('#array-wrap .cell');
      const btnNext = document.getElementById('btn-next') as HTMLButtonElement | null;

      expect(counter?.textContent).toMatch(/^Bước 1 \/ \d+$/);
      expect(codeLines.length).toBeGreaterThan(3);
      expect(cells.length).toBeGreaterThan(1);
      expect(btnNext).not.toBeNull();

      btnNext?.click();
      expect(counter?.textContent).toMatch(/^Bước 2 \/ \d+$/);
    }
  });
});
