'use client';

/**
 * Giao diện làm bài và xem lại bài luyện tập phân trang (5 câu/trang):
 * gồm đồng hồ đếm ngược, bản đồ câu hỏi nhỏ, IDE Python có gợi ý kèm Chạy thử (Run & Debug),
 * và nút Nộp bài đặt ở cuối câu cuối cùng.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Divider,
  Empty,
  Input,
  Skeleton,
  Space,
  Tag,
  Tooltip,
  Typography,
  theme,
} from 'antd';
import {
  BookOpenCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  ListChecks,
  Play,
  RotateCcw,
  Send,
  XCircle,
} from 'lucide-react';
import type {
  ClassroomPracticeEssayGrade,
  ClassroomPracticeEssayRunResult,
  ClassroomPracticeGradeResult,
  ClassroomPracticeMcqResult,
  ClassroomPracticeSet,
  PracticeSubmissionReview,
  ProblemDetail,
} from '@starter/shared';
import { apiRequest } from '../../services/api';
import { MarkdownView } from '../../components/common/markdown-view';
import { supabaseConfigured } from '../../lib/supabase/config';
import { useColorMode } from '../../providers/app-providers';
import { useMascotActions } from '../../providers/mascot-provider';
import { LiveCodeEditorCard } from '../problems/live-code-editor-card';
import { practiceRoomChannel } from '../problems/live-room';
import { useProblemLiveDoc } from '../problems/use-problem-live-doc';
import { PracticeAnswerDrawer, type AnswerDrawerTarget } from './practice-answer-drawer';
import styles from './classroom-practice-tab.module.css';

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const PAGE_SIZE = 5;

type RunnerQuestion =
  | {
      kind: 'mcq';
      id: string;
      promptMd: string;
      options: string[];
      correctIndex?: number | undefined;
      explanation?: string | undefined;
      points: number;
    }
  | {
      kind: 'essay';
      id: string;
      title: string;
      promptMd: string;
      starterCode: string;
      points: number;
      sourceProblemId?: string | null;
      legacySlug?: string;
    };

function toAnswerDrawerTarget(item: RunnerQuestion, questionNumber: number): AnswerDrawerTarget {
  if (item.kind === 'mcq') {
    return {
      kind: 'mcq',
      id: item.id,
      questionNumber,
      promptMd: item.promptMd,
      options: item.options,
      correctIndex: item.correctIndex,
      explanation: item.explanation,
    };
  }
  return {
    kind: 'essay',
    id: item.id,
    questionNumber,
    title: item.title,
    sourceProblemId: item.sourceProblemId ?? null,
  };
}

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function buildRunnerQuestions(practiceSet: ClassroomPracticeSet): RunnerQuestion[] {
  if (practiceSet.questions.length > 0) {
    return practiceSet.questions.map((q) =>
      q.type === 'mcq'
        ? {
            kind: 'mcq',
            id: q.id,
            promptMd: q.promptMd,
            options: q.options,
            correctIndex: q.correctIndex,
            explanation: q.explanation,
            points: q.points,
          }
        : {
            kind: 'essay',
            id: q.id,
            title: q.title,
            promptMd: q.promptMd,
            starterCode: q.starterCode,
            points: q.points,
            sourceProblemId: q.sourceProblemId ?? null,
          },
    );
  }

  return practiceSet.problems.map((problem) => ({
    kind: 'essay',
    id: problem.id,
    title: problem.title,
    promptMd: '',
    starterCode: '',
    points: 10,
    sourceProblemId: problem.id,
    legacySlug: problem.slug,
  }));
}

function readInitialDrafts(
  practiceSet: ClassroomPracticeSet,
  items: RunnerQuestion[],
  reviewSubmission?: PracticeSubmissionReview | null,
): Record<string, string> {
  if (reviewSubmission) {
    return { ...reviewSubmission.essayCodes };
  }
  if (typeof window === 'undefined') return {};
  const loaded: Record<string, string> = {};
  for (const item of items) {
    if (item.kind !== 'essay') continue;
    const saved = window.localStorage.getItem(`practice-draft:${practiceSet.id}:${item.id}`);
    if (saved !== null) loaded[item.id] = saved;
  }
  return loaded;
}

function toGradeFromReview(review: PracticeSubmissionReview): ClassroomPracticeGradeResult {
  return {
    score: review.score,
    maxScore: review.maxScore,
    correctCount: review.correctCount,
    totalMcq: review.totalMcq,
    essayPassedCount: review.essayPassedCount,
    essayTotal: review.essayTotal,
    submittedAt: review.submittedAt,
    results: review.results,
    essayResults: review.essayResults,
  };
}

/** Khối tự luận trong đề luyện tập: tái sử dụng `useProblemLiveDoc` và `LiveCodeEditorCard` để đồng bộ code realtime. */
function PracticeEssayQuestionBlock({
  classroomId,
  practiceSetId,
  questionId,
  sourceProblemId,
  legacySlug,
  legacyLoading,
  promptMd,
  starterCode,
  fallbackValue,
  customInput,
  readOnly,
  running,
  runResult,
  gradeResult,
  questionNumber,
  themeMode,
  onFallbackChange,
  onLiveCodeSync,
  registerCodeGetter,
  onCustomInputChange,
  onRunEssay,
  onCopySuccess,
}: {
  classroomId: string;
  practiceSetId: string;
  questionId: string;
  sourceProblemId?: string | null | undefined;
  legacySlug?: string | undefined;
  legacyLoading: boolean;
  promptMd: string;
  starterCode: string;
  fallbackValue: string;
  customInput: string;
  readOnly: boolean;
  running: boolean;
  runResult?: ClassroomPracticeEssayRunResult | undefined;
  gradeResult?: ClassroomPracticeEssayGrade | undefined;
  questionNumber: number;
  themeMode: 'dark' | 'light';
  onFallbackChange: (questionId: string, nextValue: string) => void;
  onLiveCodeSync: (questionId: string, nextValue: string) => void;
  registerCodeGetter: (questionId: string, getter: (() => string) | null) => void;
  onCustomInputChange: (questionId: string, nextInput: string) => void;
  onRunEssay: (questionId: string, code: string, customInput: string) => void;
  onCopySuccess: () => void;
}) {
  const liveEnabled =
    !readOnly &&
    supabaseConfigured &&
    Boolean(process.env.NEXT_PUBLIC_API_URL) &&
    (!legacySlug || !legacyLoading);

  const liveDoc = useProblemLiveDoc({
    classroomId,
    problemId: sourceProblemId ?? undefined,
    slug: legacySlug ?? questionId,
    starterCode,
    enabled: liveEnabled,
    roomChannel: sourceProblemId ? undefined : practiceRoomChannel(classroomId, practiceSetId, questionId),
    localDraftKey: `practice-draft:${practiceSetId}:${questionId}`,
  });

  useEffect(() => {
    if (!liveEnabled || !liveDoc.ready) {
      registerCodeGetter(questionId, null);
      return;
    }
    registerCodeGetter(questionId, () => liveDoc.getCode());
    return () => registerCodeGetter(questionId, null);
  }, [liveDoc, liveEnabled, questionId, registerCodeGetter]);

  useEffect(() => {
    if (!liveEnabled || !liveDoc.ready) return;
    onLiveCodeSync(questionId, liveDoc.codeText);
  }, [liveDoc.codeText, liveDoc.ready, liveEnabled, onLiveCodeSync, questionId]);

  const activeCode = liveEnabled ? liveDoc.codeText : fallbackValue;
  const liveNotReady = liveEnabled && !liveDoc.ready;

  function currentCode(): string {
    return liveEnabled ? liveDoc.getCode() : fallbackValue;
  }

  function handleResetStarter() {
    if (liveEnabled) {
      liveDoc.setCode(starterCode);
      return;
    }
    onFallbackChange(questionId, starterCode);
  }

  return (
    <Space orientation="vertical" size={14} style={{ width: '100%' }}>
      <div>
        {legacySlug && legacyLoading ? (
          <Skeleton active paragraph={{ rows: 4 }} />
        ) : promptMd.trim() ? (
          <MarkdownView source={promptMd} />
        ) : (
          <Typography.Text type="secondary">Không có nội dung đề bài bổ sung.</Typography.Text>
        )}
      </div>

      <LiveCodeEditorCard
        editorKey={
          liveEnabled
            ? `practice-live-${classroomId}-${sourceProblemId ?? questionId}`
            : `practice-static-${questionId}-${readOnly ? 'ro' : 'rw'}`
        }
        height={340}
        theme={themeMode === 'dark' ? 'vs-dark' : 'light'}
        liveDoc={liveEnabled ? liveDoc : undefined}
        value={liveEnabled ? undefined : fallbackValue}
        onChange={liveEnabled ? undefined : (next) => onFallbackChange(questionId, next)}
        readOnly={readOnly}
        extra={
          <Space size={6} wrap>
            <Tooltip title="Khôi phục mẫu">
              <Button
                size="small"
                type="text"
                icon={<RotateCcw size={14} />}
                aria-label="Khôi phục mẫu"
                disabled={readOnly || liveNotReady}
                onClick={handleResetStarter}
              />
            </Tooltip>
            <Tooltip title="Sao chép code">
              <Button
                size="small"
                type="text"
                icon={<Copy size={14} />}
                aria-label="Sao chép code"
                onClick={() => {
                  void navigator.clipboard.writeText(currentCode());
                  onCopySuccess();
                }}
              />
            </Tooltip>
          </Space>
        }
      />

      {!readOnly ? (
        <>
          <Input.TextArea
            rows={2}
            value={customInput}
            placeholder="Dữ liệu đầu vào stdin khi chạy thử (tùy chọn, dùng cho input())"
            onChange={(event) => onCustomInputChange(questionId, event.target.value)}
          />
          <Space wrap>
            <Button
              icon={<Play size={14} />}
              loading={running}
              disabled={!activeCode.trim() || liveNotReady}
              onClick={() => onRunEssay(questionId, currentCode(), customInput)}
            >
              Chạy thử (Run &amp; Debug)
            </Button>
          </Space>
        </>
      ) : null}

      {runResult ? (
        <Alert
          type={runResult.status === 'executed' ? 'success' : 'error'}
          showIcon
          title={
            runResult.status === 'executed'
              ? `Đã chạy thử xong (${runResult.durationMs}ms)`
              : `Lỗi chạy thử (${runResult.durationMs}ms)`
          }
          description={
            <Space orientation="vertical" size={6} style={{ width: '100%' }}>
              {runResult.error ? <Typography.Text type="danger">{runResult.error}</Typography.Text> : null}
              <pre className={styles.sampleOutput}>
                {runResult.stdout.trim() ? runResult.stdout : '(Không có dữ liệu print ra màn hình)'}
              </pre>
            </Space>
          }
        />
      ) : null}

      {gradeResult ? (
        <Alert
          type={gradeResult.status === 'passed' || gradeResult.status === 'submitted' ? 'success' : 'warning'}
          showIcon
          title={`Kết quả nộp bài câu ${questionNumber}: ${gradeResult.message}`}
        />
      ) : null}
    </Space>
  );
}

/** Trình làm bài và xem lại bài luyện tập 5 câu/trang kèm bản đồ câu hỏi và Run & Debug. */
export function PracticeSessionRunner({
  classroomId,
  practiceSet,
  reviewSubmission = null,
  canManage = false,
  onExit,
}: {
  classroomId: string;
  practiceSet: ClassroomPracticeSet;
  reviewSubmission?: PracticeSubmissionReview | null | undefined;
  canManage?: boolean | undefined;
  onExit: () => void;
}) {
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const { mode } = useColorMode();
  const { celebrate } = useMascotActions();
  const queryClient = useQueryClient();

  const isReviewMode = Boolean(reviewSubmission);
  const items = useMemo(() => buildRunnerQuestions(practiceSet), [practiceSet]);
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const [currentPage, setCurrentPage] = useState(0);
  const [activeQuestionId, setActiveQuestionId] = useState<string | null>(() => items[0]?.id ?? null);
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>(
    () => (reviewSubmission ? { ...reviewSubmission.mcqAnswers } : {}),
  );
  const [codeDrafts, setCodeDrafts] = useState<Record<string, string>>(
    () => readInitialDrafts(practiceSet, items, reviewSubmission),
  );
  const [customInputs, setCustomInputs] = useState<Record<string, string>>({});
  const [essayRunResults, setEssayRunResults] = useState<Record<string, ClassroomPracticeEssayRunResult>>({});
  const [runningEssayId, setRunningEssayId] = useState<string | null>(null);
  const [deadlineMs, setDeadlineMs] = useState(() => Date.now() + practiceSet.durationMinutes * 60_000);
  const [remainingSeconds, setRemainingSeconds] = useState(practiceSet.durationMinutes * 60);
  const [gradeResult, setGradeResult] = useState<ClassroomPracticeGradeResult | null>(
    () => (reviewSubmission ? toGradeFromReview(reviewSubmission) : null),
  );
  const [answerTarget, setAnswerTarget] = useState<AnswerDrawerTarget | null>(null);
  const autoSubmittedRef = useRef(false);
  const liveGettersRef = useRef<Record<string, () => string>>({});

  const registerCodeGetter = useCallback((questionId: string, getter: (() => string) | null) => {
    if (getter) {
      liveGettersRef.current[questionId] = getter;
    } else {
      delete liveGettersRef.current[questionId];
    }
  }, []);

  const syncLiveEssayDraft = useCallback((questionId: string, nextValue: string) => {
    setCodeDrafts((prev) => (prev[questionId] === nextValue ? prev : { ...prev, [questionId]: nextValue }));
  }, []);

  const updateEssayDraft = useCallback(
    (questionId: string, nextValue: string) => {
      setActiveQuestionId(questionId);
      setCodeDrafts((prev) => ({ ...prev, [questionId]: nextValue }));
      if (!isReviewMode && typeof window !== 'undefined') {
        window.localStorage.setItem(`practice-draft:${practiceSet.id}:${questionId}`, nextValue);
      }
    },
    [isReviewMode, practiceSet.id],
  );

  const handleCustomInputChange = useCallback((questionId: string, nextInput: string) => {
    setCustomInputs((prev) => ({ ...prev, [questionId]: nextInput }));
  }, []);

  const handleCopySuccess = useCallback(() => {
    celebrate('Đã sao chép code! Tiếp tục viết thuật toán thôi!');
  }, [celebrate]);

  const safePage = Math.min(currentPage, totalPages - 1);
  const pageStart = safePage * PAGE_SIZE;
  const pageItems = items.slice(pageStart, pageStart + PAGE_SIZE);
  const isLastPage = safePage === totalPages - 1;

  const legacySlugs = useMemo(
    () =>
      pageItems
        .filter((item): item is Extract<RunnerQuestion, { kind: 'essay' }> => item.kind === 'essay' && Boolean(item.legacySlug))
        .map((item) => ({ id: item.id, slug: item.legacySlug! })),
    [pageItems],
  );

  const legacyQueries = useQueries({
    queries: legacySlugs.map((entry) => ({
      queryKey: ['practice-legacy-problem', entry.slug],
      queryFn: () => apiRequest<ProblemDetail>(`/problems/${encodeURIComponent(entry.slug)}`),
    })),
  });

  const legacyDetailMap = new Map<string, { loading: boolean; detail?: ProblemDetail }>();
  legacySlugs.forEach((entry, idx) => {
    const query = legacyQueries[idx];
    const detail = query?.data?.data;
    legacyDetailMap.set(entry.id, {
      loading: Boolean(query?.isLoading),
      ...(detail ? { detail } : {}),
    });
  });

  const runEssayMutation = useMutation({
    mutationFn: async (payload: { questionId: string; code: string; customInput: string }) => {
      setRunningEssayId(payload.questionId);
      return apiRequest<ClassroomPracticeEssayRunResult>(
        `/classrooms/${classroomId}/practice-sets/${practiceSet.id}/run-essay`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
    },
    onSuccess: ({ data }) => {
      setEssayRunResults((prev) => ({ ...prev, [data.questionId]: data }));
      if (data.status === 'executed') {
        message.success(`Đã chạy thử xong (${data.durationMs}ms).`);
      } else {
        message.error(data.error ?? 'Mã Python gặp lỗi khi chạy thử.');
      }
    },
    onError: (error) => {
      message.error(error instanceof Error ? error.message : 'Không chạy thử được bài tự luận.');
    },
    onSettled: () => {
      setRunningEssayId(null);
    },
  });

  const { mutate: runEssay } = runEssayMutation;
  const handleRunEssay = useCallback(
    (questionId: string, code: string, customInput: string) => {
      setActiveQuestionId(questionId);
      runEssay({ questionId, code, customInput });
    },
    [runEssay],
  );

  const submitMutation = useMutation({
    mutationFn: (payload: { answers: Record<string, number>; essayCodes: Record<string, string> }) =>
      apiRequest<ClassroomPracticeGradeResult>(`/classrooms/${classroomId}/practice-sets/${practiceSet.id}/submit`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (response) => {
      const result = response.data;
      setGradeResult(result);
      void queryClient.invalidateQueries({ queryKey: ['classroom-practice-sets', classroomId] });
      const parts: string[] = [];
      if (result.totalMcq > 0) {
        parts.push(`trắc nghiệm ${result.correctCount}/${result.totalMcq} (${result.score}/${result.maxScore} điểm)`);
      }
      if (result.essayTotal > 0) {
        parts.push(`tự luận đạt/lưu ${result.essayPassedCount}/${result.essayTotal} câu`);
      }
      celebrate(`Đã nộp đề "${practiceSet.title}": ${parts.join(', ')}!`);
      message.success('Đã nộp bài và cập nhật trạng thái Đã làm.');
    },
    onError: (error) => {
      message.error(error instanceof Error ? error.message : 'Không nộp được bài luyện tập.');
    },
  });

  function collectEssayCodes(): Record<string, string> {
    const collected: Record<string, string> = {};
    for (const item of items) {
      if (item.kind !== 'essay') continue;
      const saved = liveGettersRef.current[item.id]?.() ?? codeDrafts[item.id];
      const legacyStarter = legacyDetailMap.get(item.id)?.detail?.starterCode ?? item.starterCode;
      const value = saved ?? legacyStarter;
      if (value.trim()) {
        collected[item.id] = value;
      }
    }
    return collected;
  }

  const submitLatestRef = useRef<() => void>(() => {});
  useEffect(() => {
    submitLatestRef.current = () => {
      if (isReviewMode || gradeResult || submitMutation.isPending) return;
      const essayCodes = collectEssayCodes();
      setCodeDrafts((prev) => ({ ...prev, ...essayCodes }));
      submitMutation.mutate({ answers: mcqAnswers, essayCodes });
    };
  });

  useEffect(() => {
    if (isReviewMode || gradeResult) return;
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      setRemainingSeconds(left);
      if (left === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        submitLatestRef.current();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [deadlineMs, gradeResult, isReviewMode]);

  if (items.length === 0) {
    return (
      <Card>
        <Empty description="Đề luyện tập này chưa có câu hỏi nào." />
        <Space style={{ marginTop: 16 }}>
          <Button onClick={onExit}>Quay lại kho luyện đề</Button>
        </Space>
      </Card>
    );
  }

  const mcqResultMap = new Map<string, ClassroomPracticeMcqResult>(
    (gradeResult?.results ?? []).map((item) => [item.questionId, item]),
  );
  const essayGradeMap = new Map<string, ClassroomPracticeEssayGrade>(
    (gradeResult?.essayResults ?? []).map((item) => [item.questionId, item]),
  );

  function isQuestionAnswered(item: RunnerQuestion): boolean {
    if (item.kind === 'mcq') return typeof mcqAnswers[item.id] === 'number';
    const draft = codeDrafts[item.id];
    if (draft === undefined) return false;
    return draft.trim().length > 0 && draft.trim() !== item.starterCode.trim();
  }

  const answeredCount = items.filter((item) => isQuestionAnswered(item)).length;
  const mcqCount = items.filter((item) => item.kind === 'mcq').length;
  const essayCount = items.filter((item) => item.kind === 'essay').length;

  function jumpToQuestion(index: number) {
    const targetItem = items[index];
    if (!targetItem) return;
    const targetPage = Math.floor(index / PAGE_SIZE);
    setCurrentPage(targetPage);
    setActiveQuestionId(targetItem.id);
    window.setTimeout(() => {
      document.getElementById(`practice-question-${targetItem.id}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 60);
  }

  function changePage(nextPage: number) {
    const clamped = Math.max(0, Math.min(totalPages - 1, nextPage));
    setCurrentPage(clamped);
    const firstOnPage = items[clamped * PAGE_SIZE];
    if (firstOnPage) setActiveQuestionId(firstOnPage.id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleRetry() {
    autoSubmittedRef.current = false;
    setGradeResult(null);
    setMcqAnswers({});
    setEssayRunResults({});
    setDeadlineMs(Date.now() + practiceSet.durationMinutes * 60_000);
    setRemainingSeconds(practiceSet.durationMinutes * 60);
    setCurrentPage(0);
    setActiveQuestionId(items[0]?.id ?? null);
  }

  function handleSubmit() {
    const essayCodes = collectEssayCodes();
    setCodeDrafts((prev) => ({ ...prev, ...essayCodes }));
    submitMutation.mutate({
      answers: mcqAnswers,
      essayCodes,
    });
  }

  return (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      <Card size="small">
        <Space style={{ width: '100%', justifyContent: 'space-between' }} wrap>
          <div>
            <Space wrap>
              <Typography.Title level={4} style={{ margin: 0 }}>{practiceSet.title}</Typography.Title>
              <Tag color="blue">{items.length} câu</Tag>
              {mcqCount > 0 ? <Tag>{mcqCount} trắc nghiệm</Tag> : null}
              {essayCount > 0 ? <Tag color="purple">{essayCount} tự luận</Tag> : null}
              <Tag>{`Trang ${safePage + 1}/${totalPages}`}</Tag>
              {isReviewMode ? <Tag color="cyan">Chế độ xem lại bài làm</Tag> : null}
            </Space>
            {practiceSet.description ? (
              <Typography.Paragraph type="secondary" style={{ margin: '4px 0 0' }}>
                {practiceSet.description}
              </Typography.Paragraph>
            ) : null}
          </div>
          <Space wrap>
            {!isReviewMode ? (
              <Tag color={remainingSeconds <= 60 && !gradeResult ? 'error' : 'processing'} icon={<Clock size={14} />}>
                {formatCountdown(remainingSeconds)}
              </Tag>
            ) : null}
            <Tag>{`Đã làm ${answeredCount}/${items.length}`}</Tag>
            {!isReviewMode && gradeResult ? (
              <Button icon={<RotateCcw size={14} />} onClick={handleRetry}>
                Làm lại
              </Button>
            ) : null}
            <Button onClick={onExit}>Quay lại kho luyện đề</Button>
          </Space>
        </Space>
      </Card>

      {gradeResult ? (
        <Alert
          type="success"
          showIcon
          title={
            reviewSubmission
              ? `Bài đã nộp lần #${reviewSubmission.attemptNumber} lúc ${new Date(reviewSubmission.submittedAt).toLocaleString('vi-VN')}`
              : 'Đã nộp bài thành công — Trạng thái: Đã làm'
          }
          description={
            <Space orientation="vertical" size={4}>
              <span>
                {[
                  gradeResult.totalMcq > 0
                    ? `Trắc nghiệm: ${gradeResult.correctCount}/${gradeResult.totalMcq} câu đúng (${gradeResult.score}/${gradeResult.maxScore} điểm).`
                    : null,
                  gradeResult.essayTotal > 0
                    ? `Tự luận / Lập trình: ${gradeResult.essayPassedCount}/${gradeResult.essayTotal} câu đạt kiểm tra.`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' ')}
              </span>
              {reviewSubmission && reviewSubmission.teacherScore !== null ? (
                <Typography.Text strong>
                  {`Điểm giáo viên chấm: ${reviewSubmission.teacherScore} điểm${reviewSubmission.teacherFeedback ? ` — Nhận xét: ${reviewSubmission.teacherFeedback}` : ''}`}
                </Typography.Text>
              ) : reviewSubmission?.teacherFeedback ? (
                <Typography.Text strong>{`Nhận xét giáo viên: ${reviewSubmission.teacherFeedback}`}</Typography.Text>
              ) : null}
            </Space>
          }
        />
      ) : null}

      <div className={styles.runnerLayout}>
        <div className={styles.runnerMain}>
          {pageItems.map((currentItem, localIdx) => {
            const globalIndex = pageStart + localIdx;
            const isVeryLastQuestion = globalIndex === items.length - 1;
            const legacyState = currentItem.kind === 'essay' ? legacyDetailMap.get(currentItem.id) : undefined;
            const activeEssayStarter =
              currentItem.kind === 'essay'
                ? currentItem.legacySlug
                  ? (legacyState?.detail?.starterCode ?? '')
                  : currentItem.starterCode
                : '';
            const activeEssayPrompt =
              currentItem.kind === 'essay'
                ? currentItem.legacySlug
                  ? (legacyState?.detail?.contentMd ?? '')
                  : currentItem.promptMd
                : '';
            const activeEssayValue =
              currentItem.kind === 'essay' ? (codeDrafts[currentItem.id] ?? activeEssayStarter) : '';
            const activeMcqResult = currentItem.kind === 'mcq' ? mcqResultMap.get(currentItem.id) : undefined;
            const activeEssayGrade = currentItem.kind === 'essay' ? essayGradeMap.get(currentItem.id) : undefined;
            const activeEssayRun = currentItem.kind === 'essay' ? essayRunResults[currentItem.id] : undefined;

            const isShowingAnswer = canManage && answerTarget?.id === currentItem.id;

            return (
              <Card
                key={currentItem.id}
                id={`practice-question-${currentItem.id}`}
                size="small"
                {...(activeQuestionId === currentItem.id
                  ? { style: { borderColor: token.colorPrimaryBorder, boxShadow: `0 0 0 1px ${token.colorPrimaryBorder}` } }
                  : {})}
                extra={
                  canManage ? (
                    <Tooltip title={isShowingAnswer ? 'Đang mở đáp án câu này (bấm để đóng)' : 'Xem đáp án (giáo viên)'}>
                      <Button
                        size="small"
                        type={isShowingAnswer ? 'primary' : 'text'}
                        icon={<BookOpenCheck size={15} />}
                        aria-label={`Xem đáp án câu ${globalIndex + 1}`}
                        onClick={() => {
                          setAnswerTarget((prev) =>
                            prev?.id === currentItem.id ? null : toAnswerDrawerTarget(currentItem, globalIndex + 1),
                          );
                        }}
                      />
                    </Tooltip>
                  ) : null
                }
                title={
                  <Space wrap>
                    <Typography.Text strong>{`Câu ${globalIndex + 1} / ${items.length}`}</Typography.Text>
                    <Tag
                      color={currentItem.kind === 'mcq' ? 'blue' : 'purple'}
                      icon={currentItem.kind === 'mcq' ? <ListChecks size={13} /> : <Code2 size={13} />}
                    >
                      {currentItem.kind === 'mcq' ? 'Trắc nghiệm' : 'Tự luận / Lập trình'}
                    </Tag>
                    <Tag>{currentItem.points} điểm</Tag>
                    {currentItem.kind === 'essay' ? (
                      <Typography.Text strong>{currentItem.title}</Typography.Text>
                    ) : null}
                  </Space>
                }
              >
                {currentItem.kind === 'mcq' ? (
                  <Space orientation="vertical" size={14} style={{ width: '100%' }}>
                    <MarkdownView source={currentItem.promptMd} />

                    <Divider style={{ margin: '4px 0' }} />

                    <Space orientation="vertical" size={10} style={{ width: '100%' }}>
                      {currentItem.options.map((optionText, optIndex) => {
                        const isSelected = mcqAnswers[currentItem.id] === optIndex;
                        const isCorrectOption = activeMcqResult?.correctIndex === optIndex;
                        const isWrongSelected = Boolean(activeMcqResult && isSelected && !activeMcqResult.isCorrect);

                        let borderColor = token.colorBorder;
                        let backgroundColor = 'transparent';
                        if (activeMcqResult) {
                          if (isCorrectOption) {
                            borderColor = token.colorSuccess;
                            backgroundColor = token.colorSuccessBg;
                          } else if (isWrongSelected) {
                            borderColor = token.colorError;
                            backgroundColor = token.colorErrorBg;
                          }
                        } else if (isSelected) {
                          borderColor = token.colorPrimary;
                          backgroundColor = token.colorPrimaryBg;
                        }

                        return (
                          <button
                            key={`${currentItem.id}-choice-${optIndex}`}
                            type="button"
                            disabled={Boolean(gradeResult)}
                            className={styles.mcqOptionCard}
                            style={{ borderColor, backgroundColor }}
                            onClick={() => {
                              setActiveQuestionId(currentItem.id);
                              setMcqAnswers((prev) => ({
                                ...prev,
                                [currentItem.id]: optIndex,
                              }));
                            }}
                          >
                            <span
                              className={styles.mcqBadge}
                              style={{
                                color: isSelected || isCorrectOption ? token.colorPrimary : token.colorTextSecondary,
                              }}
                            >
                              {OPTION_LETTERS[optIndex] ?? optIndex + 1}
                            </span>
                            <span style={{ flex: 1, paddingTop: 2 }}>{optionText}</span>
                            {activeMcqResult && isCorrectOption ? (
                              <CheckCircle2 size={18} color={token.colorSuccess} />
                            ) : null}
                            {activeMcqResult && isWrongSelected ? (
                              <XCircle size={18} color={token.colorError} />
                            ) : null}
                          </button>
                        );
                      })}
                    </Space>

                    {activeMcqResult ? (
                      <Alert
                        type={activeMcqResult.isCorrect ? 'success' : 'error'}
                        showIcon
                        title={
                          activeMcqResult.isCorrect
                            ? `Chính xác (+${activeMcqResult.points} điểm)`
                            : `Chưa đúng — Đáp án đúng là ${OPTION_LETTERS[activeMcqResult.correctIndex] ?? activeMcqResult.correctIndex + 1}`
                        }
                        description={activeMcqResult.explanation || undefined}
                      />
                    ) : null}
                  </Space>
                ) : (
                  <PracticeEssayQuestionBlock
                    classroomId={classroomId}
                    practiceSetId={practiceSet.id}
                    questionId={currentItem.id}
                    sourceProblemId={currentItem.sourceProblemId}
                    legacySlug={currentItem.legacySlug}
                    legacyLoading={Boolean(legacyState?.loading)}
                    promptMd={activeEssayPrompt}
                    starterCode={activeEssayStarter}
                    fallbackValue={activeEssayValue}
                    customInput={customInputs[currentItem.id] ?? ''}
                    readOnly={Boolean(gradeResult)}
                    running={runningEssayId === currentItem.id}
                    runResult={activeEssayRun}
                    gradeResult={activeEssayGrade}
                    questionNumber={globalIndex + 1}
                    themeMode={mode}
                    onFallbackChange={updateEssayDraft}
                    onLiveCodeSync={syncLiveEssayDraft}
                    registerCodeGetter={registerCodeGetter}
                    onCustomInputChange={handleCustomInputChange}
                    onRunEssay={handleRunEssay}
                    onCopySuccess={handleCopySuccess}
                  />
                )}

                {isVeryLastQuestion ? (
                  <>
                    <Divider style={{ margin: '16px 0' }} />
                    <Space style={{ width: '100%', justifyContent: 'space-between' }} wrap>
                      <Typography.Text type="secondary">
                        {isReviewMode
                          ? 'Đang xem lại bài làm đã nộp.'
                          : gradeResult
                            ? 'Bạn đã nộp đề luyện tập này.'
                            : `Bạn đã điền ${answeredCount}/${items.length} câu. Kiểm tra lại trước khi nộp bài.`}
                      </Typography.Text>
                      {isReviewMode ? (
                        <Button type="primary" onClick={onExit}>
                          Đóng chế độ xem lại
                        </Button>
                      ) : gradeResult ? (
                        <Button icon={<RotateCcw size={14} />} onClick={handleRetry}>
                          Làm lại đề này
                        </Button>
                      ) : (
                        <Button
                          type="primary"
                          size="large"
                          icon={<Send size={16} />}
                          loading={submitMutation.isPending}
                          onClick={handleSubmit}
                        >
                          Nộp bài
                        </Button>
                      )}
                    </Space>
                  </>
                ) : null}
              </Card>
            );
          })}

          {totalPages > 1 ? (
            <Space style={{ width: '100%', justifyContent: 'space-between' }} wrap>
              <Button
                icon={<ChevronLeft size={15} />}
                disabled={safePage === 0}
                onClick={() => changePage(safePage - 1)}
              >
                Trang trước
              </Button>
              <Typography.Text type="secondary">
                {`Trang ${safePage + 1} / ${totalPages} (Câu ${pageStart + 1}–${pageStart + pageItems.length})`}
              </Typography.Text>
              <Button
                type={!isLastPage ? 'primary' : 'default'}
                icon={<ChevronRight size={15} />}
                iconPlacement="end"
                disabled={isLastPage}
                onClick={() => changePage(safePage + 1)}
              >
                Trang tiếp theo
              </Button>
            </Space>
          ) : null}
        </div>

        <Card
          size="small"
          className={styles.runnerSidebar ?? ''}
          title={`Bản đồ câu hỏi (${items.length} câu)`}
        >
          <Space orientation="vertical" size={12} style={{ width: '100%' }}>
            <div className={styles.mapGrid}>
              {items.map((item, idx) => {
                const inCurrentPage = idx >= pageStart && idx < pageStart + PAGE_SIZE;
                const isActive = item.id === activeQuestionId;
                const answered = isQuestionAnswered(item);
                const itemMcqResult = item.kind === 'mcq' ? mcqResultMap.get(item.id) : undefined;
                const itemEssayGrade = item.kind === 'essay' ? essayGradeMap.get(item.id) : undefined;

                let borderColor = token.colorBorder;
                let backgroundColor = 'transparent';
                let color = token.colorText;

                if (itemMcqResult) {
                  borderColor = itemMcqResult.isCorrect ? token.colorSuccess : token.colorError;
                  backgroundColor = itemMcqResult.isCorrect ? token.colorSuccessBg : token.colorErrorBg;
                  color = itemMcqResult.isCorrect ? token.colorSuccess : token.colorError;
                } else if (itemEssayGrade) {
                  const ok = itemEssayGrade.status === 'passed' || itemEssayGrade.status === 'submitted';
                  borderColor = ok ? token.colorSuccess : token.colorWarning;
                  backgroundColor = ok ? token.colorSuccessBg : token.colorWarningBg;
                  color = ok ? token.colorSuccess : token.colorWarning;
                } else if (answered) {
                  borderColor = token.colorPrimary;
                  backgroundColor = token.colorPrimaryBg;
                  color = token.colorPrimary;
                }

                if (isActive) {
                  borderColor = token.colorPrimary;
                }

                const tooltipLabel =
                  item.kind === 'mcq'
                    ? `Câu ${idx + 1} (Trang ${Math.floor(idx / PAGE_SIZE) + 1}) · Trắc nghiệm (${item.points} điểm)`
                    : `Câu ${idx + 1} (Trang ${Math.floor(idx / PAGE_SIZE) + 1}) · Tự luận: ${item.title}`;

                return (
                  <Tooltip key={item.id} title={tooltipLabel}>
                    <button
                      type="button"
                      className={styles.mapCell}
                      style={{
                        borderColor,
                        backgroundColor,
                        color,
                        borderWidth: inCurrentPage ? 2 : 1,
                        boxShadow: isActive ? `0 0 0 2px ${token.colorPrimaryBorder}` : undefined,
                      }}
                      onClick={() => jumpToQuestion(idx)}
                    >
                      <span>{idx + 1}</span>
                      <span className={styles.mapCellType}>{item.kind === 'mcq' ? 'TN' : 'TL'}</span>
                    </button>
                  </Tooltip>
                );
              })}
            </div>

            <Divider style={{ margin: '4px 0' }} />

            <Space orientation="vertical" size={4} style={{ width: '100%', fontSize: 12 }}>
              <Typography.Text type="secondary">
                {`• Đã hoàn thành: ${answeredCount}/${items.length} câu`}
              </Typography.Text>
              <Typography.Text type="secondary">
                {`• Hiển thị 5 câu/trang (Trang ${safePage + 1}/${totalPages})`}
              </Typography.Text>
              <Typography.Text type="secondary">
                • Bấm số câu để nhảy tới trang &amp; câu tương ứng
              </Typography.Text>
            </Space>

            {!isLastPage ? (
              <Button block onClick={() => jumpToQuestion(items.length - 1)}>
                Đến câu cuối để nộp bài
              </Button>
            ) : null}
          </Space>
        </Card>
      </div>

      {canManage ? (
        <PracticeAnswerDrawer target={answerTarget} onClose={() => setAnswerTarget(null)} />
      ) : null}
    </Space>
  );
}
