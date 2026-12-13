/**
 * Hiển thị công thức LaTeX trong Markdown đề bài bằng KaTeX.
 * Hỗ trợ `$...$`, `$$...$$` và cả công thức giáo viên lỡ đặt trong backtick (vd. `V = \frac{4}{3}\pi R^3`),
 * vì trước đây trình xem không có math nên nhiều đề đã soạn theo cách đó.
 */

import katex from 'katex';
import type { MarkedExtension, Tokens } from 'marked';

/** Lệnh LaTeX phổ biến trong đề Tin học; chỉ codespan chứa một trong số này mới được coi là công thức. */
const LATEX_COMMAND = /\\(?:d?frac|sqrt|pi|cdot|times|div|pm|leq?|geq?|neq?|approx|equiv|sum|prod|int|infty|log|ln|sin|cos|tan|lfloor|rfloor|lceil|rceil|binom|overline|left|right|mathbb|alpha|beta|gamma|delta|Delta|theta|lambda|mu|sigma|Sigma|omega|varepsilon|epsilon)(?![a-zA-Z])/;

// `$` mở không theo sau khoảng trắng và `$` đóng không đứng sau khoảng trắng, để "giá $5 và $10" không bị nhận nhầm.
const INLINE_MATH = /^\$(?!\s)((?:\\\$|[^$\n])+?)(?<!\s)\$(?!\d)/;
const BLOCK_MATH = /^\$\$([\s\S]+?)\$\$/;

function renderMath(tex: string, displayMode: boolean): string {
  return katex.renderToString(tex.trim(), { displayMode, throwOnError: false, output: 'html' });
}

/** Marked đã escape HTML trong codespan; phải trả lại ký tự gốc trước khi đưa cho KaTeX. */
function unescapeHtml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

type MathToken = { type: 'blockMath' | 'inlineMath'; raw: string; text: string };

export const markdownMathExtension: MarkedExtension = {
  extensions: [
    {
      name: 'blockMath',
      level: 'inline',
      start: (src) => src.indexOf('$$'),
      tokenizer(src) {
        const match = BLOCK_MATH.exec(src);
        if (match) return { type: 'blockMath', raw: match[0], text: match[1] ?? '' } satisfies MathToken;
        return undefined;
      },
      renderer: (token) => renderMath((token as MathToken).text, true),
    },
    {
      name: 'inlineMath',
      level: 'inline',
      start: (src) => src.indexOf('$'),
      tokenizer(src) {
        const match = INLINE_MATH.exec(src);
        if (match) return { type: 'inlineMath', raw: match[0], text: match[1] ?? '' } satisfies MathToken;
        return undefined;
      },
      renderer: (token) => renderMath((token as MathToken).text, false),
    },
  ],
  renderer: {
    codespan(token: Tokens.Codespan) {
      const source = unescapeHtml(token.text);
      // Trả false để Marked dùng renderer mặc định cho code bình thường.
      return LATEX_COMMAND.test(source) ? renderMath(source, false) : false;
    },
  },
};
