'use client';

import { useEffect, useState } from 'react';
import { Skeleton } from 'antd';
import { Marked } from 'marked';
import 'katex/dist/katex.min.css';
import { markdownMathExtension } from '../../lib/markdown-math';
import { sanitizeRichHtml } from '../../lib/sanitize-html';
import styles from './markdown-view.module.css';

// Instance riêng để extension công thức không làm thay đổi cấu hình `marked` toàn cục.
const markdown = new Marked({ gfm: true }, markdownMathExtension);

/** Chỉ đưa HTML đã lọc vào DOM; bản gốc Markdown vẫn được giữ riêng để xuất lại. */
export function MarkdownView({ source }: { source: string }) {
  const [rendered, setRendered] = useState<{ source: string; html: string } | null>(null);

  useEffect(() => {
    let active = true;
    Promise.resolve(markdown.parse(source, { async: false })).then((parsed) => {
      if (active) setRendered({ source, html: sanitizeRichHtml(parsed) });
    });
    return () => { active = false; };
  }, [source]);

  if (source.trim() && rendered?.source !== source) {
    return <Skeleton active paragraph={{ rows: 5 }} />;
  }

  return <div className={styles.content} dangerouslySetInnerHTML={{ __html: rendered?.html ?? '' }} />;
}
