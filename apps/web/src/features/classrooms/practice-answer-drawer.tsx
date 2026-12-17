'use client';

/**
 * Ngăn kéo đáp án không chặn thao tác (mask=false) ở cạnh phải màn hình dành cho giáo viên:
 * cho phép xem lời giải/test hoặc đáp án trắc nghiệm song song khi vẫn gõ code và chuyển câu bình thường.
 */

import { useQuery } from '@tanstack/react-query';
import { Alert, App, Button, Card, Descriptions, Drawer, Skeleton, Space, Tag, Typography } from 'antd';
import { BookOpenCheck, Copy } from 'lucide-react';
import type { ProblemDetail } from '@starter/shared';
import { SolutionPreview } from '../../components/common/solution-preview';
import { MarkdownView } from '../../components/common/markdown-view';
import { apiRequest } from '../../services/api';
import styles from './classroom-practice-tab.module.css';

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export type AnswerDrawerTarget =
  | {
      kind: 'mcq';
      id: string;
      questionNumber: number;
      promptMd: string;
      options: string[];
      correctIndex?: number | undefined;
      explanation?: string | undefined;
    }
  | {
      kind: 'essay';
      id: string;
      questionNumber: number;
      title: string;
      sourceProblemId?: string | null | undefined;
    };

/** Panel trượt bên phải hiển thị đáp án cho giáo viên mà không khóa thao tác bên ngoài. */
export function PracticeAnswerDrawer({
  target,
  onClose,
}: {
  target: AnswerDrawerTarget | null;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const sourceProblemId = target?.kind === 'essay' ? (target.sourceProblemId ?? null) : null;

  const problemQuery = useQuery({
    queryKey: ['practice-answer-problem', sourceProblemId],
    enabled: Boolean(sourceProblemId),
    queryFn: () => apiRequest<ProblemDetail>(`/problems/${encodeURIComponent(sourceProblemId!)}`),
  });

  const detail = problemQuery.data?.data;

  function renderMcqBody(mcq: Extract<AnswerDrawerTarget, { kind: 'mcq' }>) {
    if (typeof mcq.correctIndex !== 'number' || !mcq.options[mcq.correctIndex]) {
      return (
        <Alert
          type="info"
          showIcon
          title="Chưa có thông tin đáp án đúng cho câu hỏi này."
        />
      );
    }
    const letter = OPTION_LETTERS[mcq.correctIndex] ?? String(mcq.correctIndex + 1);
    return (
      <Space orientation="vertical" size={12} style={{ width: '100%' }}>
        <Card size="small">
          <Space orientation="vertical" size={8} style={{ width: '100%' }}>
            <Space wrap>
              <Tag color="success">{`Đáp án đúng: ${letter}`}</Tag>
            </Space>
            <Typography.Text strong>{mcq.options[mcq.correctIndex]}</Typography.Text>
          </Space>
        </Card>
        {mcq.explanation?.trim() ? (
          <Card size="small" title="Giải thích">
            <MarkdownView source={mcq.explanation} />
          </Card>
        ) : null}
      </Space>
    );
  }

  function renderEssayBody(essay: Extract<AnswerDrawerTarget, { kind: 'essay' }>) {
    if (!essay.sourceProblemId) {
      return (
        <Alert
          type="info"
          showIcon
          title="Câu tự luận tạo trực tiếp trong đề"
          description="Câu hỏi này không liên kết với bài trong Kho bài tập nên chưa có tài liệu đáp án đính kèm."
        />
      );
    }

    if (problemQuery.isLoading) {
      return <Skeleton active paragraph={{ rows: 8 }} />;
    }

    if (problemQuery.isError) {
      return (
        <Alert
          type="error"
          showIcon
          title="Không tải được đáp án"
          description={problemQuery.error instanceof Error ? problemQuery.error.message : 'Vui lòng thử lại.'}
          action={
            <Button size="small" onClick={() => void problemQuery.refetch()}>
              Thử lại
            </Button>
          }
        />
      );
    }

    if (!detail) return null;

    const hasMarkdownSolution = detail.teacherSolution?.format === 'markdown';
    const refCode = detail.referenceCode?.trim() ?? '';

    return (
      <Space orientation="vertical" size={14} style={{ width: '100%' }}>
        {refCode ? (
          <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button
              size="small"
              icon={<Copy size={13} />}
              onClick={() => {
                void navigator.clipboard.writeText(refCode);
                message.success('Đã sao chép code đáp án.');
              }}
            >
              Sao chép code đáp án
            </Button>
          </Space>
        ) : null}

        {detail.teacherSolution ? (
          <SolutionPreview solution={detail.teacherSolution} problemId={detail.id} />
        ) : null}

        {refCode && !hasMarkdownSolution ? (
          <Card size="small" title="Code tham khảo">
            <pre className={styles.sampleOutput}>{refCode}</pre>
          </Card>
        ) : null}

        {!detail.teacherSolution && !refCode ? (
          <Alert
            type="warning"
            showIcon
            title="Bài tập chưa có đáp án mẫu"
            description="Bạn có thể bổ sung code mẫu hoặc tài liệu đáp án trong trang chỉnh sửa bài tập."
          />
        ) : null}

        {detail.tests.length > 0 ? (
          <Card size="small" title={`Bộ test chấm (${detail.tests.length})`}>
            <Space orientation="vertical" size={8} style={{ width: '100%' }}>
              {detail.tests.map((test, idx) => (
                <Descriptions
                  key={`${test.visibility}-${idx}`}
                  size="small"
                  column={1}
                  bordered
                  items={[
                    {
                      key: 'meta',
                      label: `Test #${idx + 1}`,
                      children: (
                        <Tag color={test.visibility === 'sample' ? 'blue' : 'default'}>
                          {test.visibility === 'sample' ? 'Mẫu' : 'Ẩn'}
                        </Tag>
                      ),
                    },
                    ...(test.input
                      ? [{ key: 'in', label: 'Input', children: <pre className={styles.sampleOutput}>{test.input}</pre> }]
                      : []),
                    { key: 'exp', label: 'Output mong đợi', children: <pre className={styles.sampleOutput}>{test.expected}</pre> },
                  ]}
                />
              ))}
            </Space>
          </Card>
        ) : null}
      </Space>
    );
  }

  return (
    <Drawer
      open={Boolean(target)}
      onClose={onClose}
      placement="right"
      size={460}
      mask={false}
      focusable={{ trap: false, focusTriggerAfterClose: false }}
      styles={{
        wrapper: { maxWidth: '92vw', boxShadow: '-8px 0 28px rgba(0, 0, 0, 0.14)' },
        body: { padding: 16 },
      }}
      title={
        target ? (
          <Space size={8} wrap>
            <BookOpenCheck size={16} />
            <span>
              {target.kind === 'essay'
                ? `Đáp án câu ${target.questionNumber}: ${target.title}`
                : `Đáp án câu ${target.questionNumber} (Trắc nghiệm)`}
            </span>
          </Space>
        ) : (
          'Đáp án'
        )
      }
    >
      {target ? (
        target.kind === 'mcq' ? renderMcqBody(target) : renderEssayBody(target)
      ) : null}
    </Drawer>
  );
}
