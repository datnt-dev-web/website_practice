'use client';

import { useEffect, useState } from 'react';
import { Alert, Button, Modal, Skeleton, Space, Tag, Tooltip, Typography } from 'antd';
import { Download, ExternalLink, FileText, Maximize2, Minimize2, Trash2 } from 'lucide-react';
import type { ProblemSolution } from '@starter/shared';
import { apiRequestBlob } from '../../services/api';
import { sanitizeRichHtml } from '../../lib/sanitize-html';
import { formatFileSize } from '../../features/problems/solution-file';
import { MarkdownView } from './markdown-view';
import markdownStyles from './markdown-view.module.css';
import styles from './solution-preview.module.css';

const formatLabels: Record<ProblemSolution['format'], string> = {
  markdown: 'Markdown',
  pdf: 'PDF',
  docx: 'Word (.docx)',
  doc: 'Word (.doc)',
};

type PreviewState = {
  key: string;
  blob: Blob | null;
  pdfUrl: string | null;
  docxHtml: string;
  error: string;
};

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Hiển thị bản xem trước và nút tải xuống cho tài liệu đáp án của giáo viên (.md, .pdf, .docx, .doc). */
export function SolutionPreview({
  solution,
  problemId,
  downloadPath,
  localFile,
  onRemove,
}: {
  solution: ProblemSolution;
  problemId?: string | undefined;
  downloadPath?: string | undefined;
  localFile?: File | null | undefined;
  onRemove?: (() => void) | undefined;
}) {
  const binarySolution = solution.format === 'markdown' ? null : solution;
  const resolvedDownloadPath = downloadPath ?? (problemId ? `/problems/${problemId}/solution-file` : undefined);
  const needsAsyncPreview = binarySolution?.format === 'pdf' || binarySolution?.format === 'docx';
  const previewKey = binarySolution && needsAsyncPreview
    ? `${binarySolution.format}:${binarySolution.storagePath}:${resolvedDownloadPath ?? ''}:${localFile?.name ?? ''}:${localFile?.size ?? 0}`
    : '';

  const [state, setState] = useState<PreviewState | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (!binarySolution || !needsAsyncPreview || !previewKey) return;
    const { format, mimeType } = binarySolution;
    let active = true;
    let createdUrl: string | null = null;

    const load = async () => {
      try {
        const sourceBlob = localFile ?? (resolvedDownloadPath ? await apiRequestBlob(resolvedDownloadPath) : null);
        if (!active) return;
        if (!sourceBlob) {
          setState({ key: previewKey, blob: null, pdfUrl: null, docxHtml: '', error: 'Không tìm thấy dữ liệu tệp để xem trước.' });
          return;
        }
        const typedBlob = sourceBlob.type === mimeType ? sourceBlob : new Blob([sourceBlob], { type: mimeType });
        if (format === 'pdf') {
          createdUrl = URL.createObjectURL(typedBlob);
          setState({ key: previewKey, blob: typedBlob, pdfUrl: createdUrl, docxHtml: '', error: '' });
          return;
        }
        const mammoth = await import('mammoth');
        const { value } = await mammoth.convertToHtml({ arrayBuffer: await typedBlob.arrayBuffer() });
        if (!active) return;
        const cleanHtml = sanitizeRichHtml(value);
        setState({ key: previewKey, blob: typedBlob, pdfUrl: null, docxHtml: cleanHtml, error: '' });
      } catch (cause) {
        if (active) {
          setState({ key: previewKey, blob: null, pdfUrl: null, docxHtml: '', error: cause instanceof Error ? cause.message : 'Không thể xem trước tài liệu.' });
        }
      }
    };

    void load();
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [binarySolution, localFile, needsAsyncPreview, previewKey, resolvedDownloadPath]);

  const current = previewKey && state?.key === previewKey ? state : null;
  const loading = Boolean(previewKey && !current);
  const error = current?.error || downloadError;
  const pdfUrl = current?.pdfUrl ?? null;
  const docxHtml = current?.docxHtml ?? '';

  async function handleDownload() {
    setDownloadError('');
    if (solution.format === 'markdown') {
      triggerBlobDownload(new Blob([solution.contentMd], { type: 'text/markdown;charset=utf-8' }), solution.fileName);
      return;
    }
    setDownloading(true);
    try {
      const targetBlob = current?.blob ?? localFile ?? (resolvedDownloadPath ? await apiRequestBlob(resolvedDownloadPath) : null);
      if (!targetBlob) {
        setDownloadError('Không tìm thấy tệp đáp án để tải xuống.');
        return;
      }
      triggerBlobDownload(targetBlob, solution.fileName);
    } catch (cause) {
      setDownloadError(cause instanceof Error ? cause.message : 'Không tải được tài liệu.');
    } finally {
      setDownloading(false);
    }
  }

  const canFullscreen = solution.format === 'markdown' || solution.format === 'pdf' || solution.format === 'docx';

  function renderPreviewBody(isFull: boolean) {
    return (
      <>
        {solution.format === 'markdown' && (
          <div className={styles.previewBox}>
            <MarkdownView source={solution.contentMd} />
          </div>
        )}

        {solution.format === 'pdf' && (
          loading ? <Skeleton active paragraph={{ rows: 6 }} /> : pdfUrl ? (
            <iframe
              className={isFull ? styles.pdfFrameFull : styles.pdfFrame}
              loading="lazy"
              title={`Xem trước đáp án ${solution.fileName}`}
              src={pdfUrl}
            />
          ) : null
        )}

        {solution.format === 'docx' && (
          loading ? <Skeleton active paragraph={{ rows: 6 }} /> : docxHtml ? (
            <div className={styles.previewBox}>
              <div className={markdownStyles.content} dangerouslySetInnerHTML={{ __html: docxHtml }} />
            </div>
          ) : !error ? (
            <Alert type="info" showIcon title="Tệp Word chưa có nội dung văn bản để hiển thị" />
          ) : null
        )}

        {solution.format === 'doc' && (
          <Alert
            type="info"
            showIcon
            title="Định dạng Word cũ (.doc) chưa hỗ trợ xem trước trực tiếp"
            description="Bạn vẫn có thể tải tệp về máy bằng nút Tải xuống ở trên. Để xem trước ngay trên web, hãy dùng .docx, .pdf hoặc .md."
          />
        )}
      </>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.meta}>
          <FileText size={16} aria-hidden="true" />
          <span className={styles.fileName}>{solution.fileName}</span>
          <Tag color="blue">{formatLabels[solution.format]}</Tag>
          {solution.format !== 'markdown' && (
            <Typography.Text type="secondary">{formatFileSize(solution.sizeBytes)}</Typography.Text>
          )}
        </div>
        <Space wrap>
          {solution.format === 'pdf' && pdfUrl && (
            <Button size="small" icon={<ExternalLink size={14} />} onClick={() => window.open(pdfUrl, '_blank', 'noopener,noreferrer')}>
              Mở tab mới
            </Button>
          )}
          {canFullscreen && (
            <Tooltip title="Phóng to toàn màn hình">
              <Button
                size="small"
                icon={<Maximize2 size={14} />}
                aria-label="Phóng to toàn màn hình"
                onClick={() => setFullscreen(true)}
              />
            </Tooltip>
          )}
          <Button size="small" icon={<Download size={14} />} loading={downloading} onClick={() => void handleDownload()}>
            Tải xuống
          </Button>
          {onRemove && (
            <Button size="small" danger icon={<Trash2 size={14} />} onClick={onRemove}>
              Xóa file
            </Button>
          )}
        </Space>
      </div>

      {error && <Alert type="error" showIcon title="Không xem trước được tài liệu" description={error} />}

      {renderPreviewBody(false)}

      <Modal
        open={fullscreen}
        onCancel={() => setFullscreen(false)}
        footer={null}
        closable={false}
        width="100vw"
        style={{ top: 0, maxWidth: '100vw', margin: 0, paddingBottom: 0 }}
        styles={{
          container: { borderRadius: 0, minHeight: '100vh' },
          body: { height: 'calc(100vh - 76px)', overflowY: 'auto', padding: 20 },
        }}
        title={
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <Space wrap>
              <FileText size={16} aria-hidden="true" />
              <span>{solution.fileName}</span>
              <Tag color="blue">{formatLabels[solution.format]}</Tag>
            </Space>
            <Space wrap>
              <Button size="small" icon={<Download size={14} />} loading={downloading} onClick={() => void handleDownload()}>
                Tải xuống
              </Button>
              <Tooltip title="Thu nhỏ">
                <Button
                  size="small"
                  icon={<Minimize2 size={14} />}
                  aria-label="Thu nhỏ"
                  onClick={() => setFullscreen(false)}
                >
                  Thu nhỏ
                </Button>
              </Tooltip>
            </Space>
          </div>
        }
      >
        {error && <Alert type="error" showIcon style={{ marginBottom: 12 }} title="Không xem trước được tài liệu" description={error} />}
        {renderPreviewBody(true)}
      </Modal>
    </div>
  );
}
