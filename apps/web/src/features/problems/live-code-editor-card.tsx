'use client';

/**
 * Thẻ trình soạn thảo Python dùng chung giữa Kho bài tập và Luyện đề:
 * hiển thị trạng thái kết nối Realtime, danh sách người đang mở, con trỏ từ xa và cảnh báo đồng bộ bản nháp.
 */

import type { ReactNode } from 'react';
import { Alert, Button, Card, Skeleton, Space, Tooltip, Typography, theme as antdTheme } from 'antd';
import { Users } from 'lucide-react';
import { CodeEditor } from '../../components/common/code-editor';
import type { useProblemLiveDoc } from './use-problem-live-doc';
import styles from './problem-workspace.module.css';

export type ProblemLiveDocState = ReturnType<typeof useProblemLiveDoc>;

/** Thẻ IDE Python có hỗ trợ đồng bộ realtime Yjs/Supabase hoặc chế độ đọc/làm cục bộ. */
export function LiveCodeEditorCard({
  editorKey,
  title = 'main.py',
  subtitle = 'Python 3',
  height = 440,
  theme,
  liveDoc,
  value,
  onChange,
  readOnly = false,
  showEditor = true,
  extra,
  footer,
  className,
}: {
  editorKey: string;
  title?: ReactNode;
  subtitle?: ReactNode;
  height?: number;
  theme: 'vs-dark' | 'light';
  liveDoc?: ProblemLiveDocState | undefined;
  value?: string | undefined;
  onChange?: ((next: string) => void) | undefined;
  readOnly?: boolean;
  showEditor?: boolean;
  extra?: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const { token } = antdTheme.useToken();
  const isLiveMode = Boolean(liveDoc);

  return (
    <>
      {liveDoc?.peerCss ? <style>{liveDoc.peerCss}</style> : null}
      <Card
        size="small"
        {...(className ? { className } : {})}
        title={
          <Space size={8} wrap style={{ fontSize: 12, fontWeight: 400 }}>
            <Typography.Text strong style={{ fontSize: 13 }}>
              {title}
            </Typography.Text>
            {subtitle ? (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {subtitle}
              </Typography.Text>
            ) : null}
            {liveDoc ? (
              <Typography.Text
                style={{
                  fontSize: 12,
                  color: liveDoc.connected ? token.colorSuccess : token.colorTextSecondary,
                }}
              >
                <span
                  className={styles.liveDot}
                  style={{ background: liveDoc.connected ? token.colorSuccess : token.colorTextQuaternary }}
                />
                {liveDoc.connected ? 'Realtime' : 'Đang kết nối...'}
              </Typography.Text>
            ) : null}
            {liveDoc && liveDoc.onlinePeers.length > 0 ? (
              <Tooltip title={`${liveDoc.onlinePeers.length} người đang mở`}>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  <Users size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
                  {liveDoc.onlinePeers.map((peer, index) => (
                    <span key={peer.tabId ?? peer.userId}>
                      {index > 0 ? ', ' : ''}
                      <span className={styles.liveDot} style={{ background: peer.color }} />
                      {`${peer.username}${peer.isTeacher ? ' (GV)' : ''}`}
                    </span>
                  ))}
                </Typography.Text>
              </Tooltip>
            ) : null}
          </Space>
        }
        extra={extra}
        styles={{ body: { padding: 0, overflow: 'hidden', borderRadius: 8 } }}
      >
        {liveDoc?.loadError ? (
          <Alert
            type="error"
            showIcon
            banner
            title={liveDoc.loadError}
            action={
              <Button size="small" onClick={liveDoc.retryLoad}>
                Thử lại
              </Button>
            }
          />
        ) : null}
        {liveDoc?.saveError ? <Alert type="warning" showIcon banner title={liveDoc.saveError} /> : null}

        {showEditor ? (
          isLiveMode && liveDoc ? (
            <CodeEditor
              key={editorKey}
              language="python"
              theme={theme}
              height={height}
              defaultValue={liveDoc.codeText}
              options={{ readOnly: Boolean(readOnly || !(liveDoc.canEdit && liveDoc.ready)) }}
              onMount={(editor, monaco) => liveDoc.handleEditorMount(editor, monaco)}
            />
          ) : (
            <CodeEditor
              key={editorKey}
              language="python"
              theme={theme}
              height={height}
              value={value ?? ''}
              options={{ readOnly }}
              onChange={(next) => onChange?.(next ?? '')}
            />
          )
        ) : (
          <Skeleton active paragraph={{ rows: 8 }} style={{ padding: 12 }} />
        )}

        {footer}
      </Card>
    </>
  );
}
