'use client';

/**
 * Không gian làm bài lập trình Python trong Kho bài tập: hiển thị đề bài,
 * trình soạn thảo có gợi ý code, chức năng chạy thử test mẫu, nộp bài chấm test ẩn và lịch sử nộp.
 */

import { useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Empty,
  Grid,
  Input,
  Skeleton,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  theme,
} from 'antd';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Lightbulb,
  Play,
  Printer,
  RotateCcw,
  Send,
  Terminal,
  Users,
  XCircle,
} from 'lucide-react';
import type {
  ProblemDetail,
  ProblemFreeformRunResult,
  ProblemHintResult,
  ProblemPage,
  ProblemRunResult,
  ProblemSubmissionSummary,
  ProblemSubmitResult,
} from '@starter/shared';
import { CodeEditor } from '../../components/common/code-editor';
import { MarkdownView } from '../../components/common/markdown-view';
import { useColorMode } from '../../providers/app-providers';
import { useMascotActions } from '../../providers/mascot-provider';
import { apiRequest } from '../../services/api';
import { supabaseConfigured } from '../../lib/supabase/config';
import { useProblemLiveDoc } from './use-problem-live-doc';
import styles from './problem-workspace.module.css';

const SolutionPreview = dynamic(() => import('../../components/common/solution-preview').then((m) => m.SolutionPreview), {
  ssr: false,
  loading: () => <Skeleton active paragraph={{ rows: 4 }} />,
});

/** Chiều cao editor trong khung làm bài (px). */
const EDITOR_HEIGHT = 440;

function readSavedProblemDraft(slug: string): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(`problem-draft:${slug}`);
}

/**
 * Phần thân không gian làm bài (đề, editor realtime, chạy thử/nộp/gợi ý) — dùng chung giữa trang làm bài
 * và trang tổng hợp của giáo viên. `compact` ẩn lịch sử nộp của chính người xem; `extraTab` thêm một tab
 * cạnh đề bài (vd. bài làm học sinh ở trang tổng hợp).
 */
export function ProblemWorkspacePanel({
  slug,
  classroomId,
  compact = false,
  extraTab,
}: {
  slug: string;
  classroomId?: string | undefined;
  compact?: boolean;
  extraTab?: { label: string; content: ReactNode } | undefined;
}) {
  const enabled = supabaseConfigured && Boolean(process.env.NEXT_PUBLIC_API_URL);
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const { mode } = useColorMode();
  const { celebrate, react } = useMascotActions();
  const screens = Grid.useBreakpoint();
  const { token } = theme.useToken();
  const isMobile = screens.md === false;
  const [draftCode, setDraftCode] = useState<string | null>(() => readSavedProblemDraft(slug));
  const [customInput, setCustomInput] = useState('');
  const [tab, setTab] = useState('statement');
  const [debugOutput, setDebugOutput] = useState<ProblemFreeformRunResult | null>(null);
  const [submitFeedback, setSubmitFeedback] = useState<ProblemRunResult | null>(null);
  const [hintResult, setHintResult] = useState<ProblemHintResult | null>(null);
  const showCodeEditor = !isMobile || tab === 'code';

  const problem = useQuery({
    queryKey: ['problem', slug],
    enabled,
    queryFn: () => apiRequest<ProblemDetail>(`/problems/${encodeURIComponent(slug)}`),
  });
  const item = problem.data?.data;

  const liveDoc = useProblemLiveDoc({
    classroomId,
    problemId: item?.id,
    slug,
    starterCode: item?.starterCode ?? '',
    editable: item?.editable,
    enabled: enabled && Boolean(classroomId),
  });

  const submissions = useQuery({
    queryKey: ['problem-submissions', item?.id],
    enabled: enabled && Boolean(item?.id),
    queryFn: () => apiRequest<ProblemSubmissionSummary[]>(`/problems/${encodeURIComponent(item!.id)}/submissions`),
  });

  const runMutation = useMutation({
    mutationFn: (payload: { code: string; customInput: string }) =>
      apiRequest<ProblemFreeformRunResult>(`/problems/${encodeURIComponent(item!.id)}/run`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: ({ data }) => {
      setDebugOutput(data);
      if (data.executed) {
        message.success(`Đã chạy xong (${data.durationMs}ms).`);
      } else {
        react('oops', 'Ui da! Code gặp lỗi khi chạy thử — bấm "Gợi ý sửa lỗi" để xem hướng dẫn nhé!');
        message.error(data.error ?? 'Mã Python gặp lỗi khi chạy thử.');
      }
    },
    onError: (error) => {
      message.error(error instanceof Error ? error.message : 'Không chạy thử được mã nguồn.');
    },
  });

  const submitMutation = useMutation({
    mutationFn: (sourceCode: string) =>
      apiRequest<ProblemSubmitResult>(`/problems/${encodeURIComponent(item!.id)}/submit`, {
        method: 'POST',
        body: JSON.stringify({ code: sourceCode }),
      }),
    onSuccess: ({ data }) => {
      setSubmitFeedback(data.run);
      void queryClient.invalidateQueries({ queryKey: ['problem-submissions', item?.id] });
      void queryClient.invalidateQueries({ queryKey: ['problems'] });
      void queryClient.invalidateQueries({ queryKey: ['problem-nav'] });
      void queryClient.invalidateQueries({ queryKey: ['learning-progress'] });
      if (data.run.status === 'passed') {
        celebrate(`Xuất sắc! Bạn đã hoàn thành bài "${item?.title ?? ''}" (${data.run.passedCount}/${data.run.totalCount} test)!`);
        message.success('Nộp bài thành công: Đạt toàn bộ test!');
      } else {
        react('oops', 'Gần được rồi! Bấm "Gợi ý sửa lỗi" nếu bạn cần thêm chỉ dẫn.');
        message.info(`Đã lưu bài nộp: đạt ${data.run.passedCount}/${data.run.totalCount} test.`);
      }
    },
    onError: (error) => {
      message.error(error instanceof Error ? error.message : 'Không nộp được bài.');
    },
  });

  const hintMutation = useMutation({
    mutationFn: () => {
      const failedCase = submitFeedback?.cases.find((c) => !c.passed);
      const errMsg = debugOutput?.error ?? submitFeedback?.compileError ?? failedCase?.error ?? undefined;
      return apiRequest<ProblemHintResult>(`/problems/${encodeURIComponent(item!.id)}/hint`, {
        method: 'POST',
        body: JSON.stringify({
          code,
          ...(errMsg ? { errorMessage: errMsg } : {}),
          ...(failedCase?.actual ? { actualOutput: failedCase.actual } : {}),
          ...(failedCase?.expected ? { expectedOutput: failedCase.expected } : {}),
        }),
      });
    },
    onSuccess: ({ data }) => {
      setHintResult(data);
      react('curious', 'Bé Py đã phân tích bài làm của bạn — cùng xem gợi ý nhé!');
    },
    onError: (error) => {
      message.error(error instanceof Error ? error.message : 'Không lấy được gợi ý.');
    },
  });

  const code = classroomId ? liveDoc.codeText : (draftCode ?? item?.starterCode ?? '');
  // Trong lớp, chưa nạp xong bản nháp (hoặc nạp lỗi) thì chưa cho chạy/nộp để không gửi code rỗng hay code mẫu.
  const liveDocNotReady = Boolean(classroomId) && !liveDoc.ready;
  const submissionItems = submissions.data?.data ?? [];

  function getCurrentCode(): string {
    return classroomId ? liveDoc.getCode() : code;
  }

  function updateCodeDraft(next: string) {
    if (classroomId) {
      liveDoc.setCode(next);
      return;
    }
    setDraftCode(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(`problem-draft:${slug}`, next);
    }
  }

  function resetToStarter() {
    setHintResult(null);
    if (classroomId) {
      liveDoc.setCode(item?.starterCode ?? '');
      return;
    }
    setDraftCode(null);
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(`problem-draft:${slug}`);
    }
  }

  function insertQuickDebugCall() {
    const firstSample = item?.tests.find((t) => t.visibility === 'sample');
    if (!item || !firstSample) return;
    if (item.judgeMode === 'stdin') {
      setCustomInput(firstSample.input);
      message.info('Đã nạp dữ liệu test mẫu #1 vào ô stdin.');
      return;
    }
    const activeCode = getCurrentCode();
    const fnMatch = /^def\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/m.exec(activeCode);
    const fnName = fnMatch?.[1];
    if (!fnName) {
      message.warning('Hãy định nghĩa hàm def trước khi chèn lệnh gọi kiểm tra.');
      return;
    }
    const snippet = `\n# Kiểm tra nhanh với dữ liệu mẫu:\nprint(${fnName}(${firstSample.input}))`;
    if (activeCode.includes(`print(${fnName}(`)) {
      message.info('Code đã có sẵn lệnh print kiểm tra hàm.');
      return;
    }
    updateCodeDraft(`${activeCode.trimEnd()}${snippet}\n`);
    message.success('Đã chèn dòng print kiểm tra ở cuối code — bấm Chạy thử để xem kết quả!');
  }

  const sampleTests = item?.tests ?? [];
  const statementTabs = [
    { key: 'statement', label: 'Đề bài' },
    { key: 'samples', label: `Test mẫu${sampleTests.length ? ` · ${sampleTests.length}` : ''}` },
    ...(!compact && submissionItems.length > 0 ? [{ key: 'history', label: `Bài nộp · ${submissionItems.length}` }] : []),
    ...(extraTab ? [{ key: 'extra', label: extraTab.label }] : []),
    // Màn hình hẹp chỉ hiện một cột: đưa editor thành một tab để chuyển qua lại với đề.
    ...(isMobile ? [{ key: 'code', label: 'Code' }] : []),
  ];
  const activeTab = statementTabs.some((t) => t.key === tab) ? tab : 'statement';

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      {problem.error && (
        <Alert
          type="error"
          showIcon
          title="Không mở được bài tập"
          description={problem.error.message}
          action={<Button onClick={() => void problem.refetch()}>Thử lại</Button>}
        />
      )}
      {problem.isLoading && <Card loading />}

      {item && (
        <>
          <div className={styles.columns}>
            <Card size="small" className={styles.statement ?? ''} styles={{ body: { paddingTop: 0 } }}>
              <Tabs size="small" activeKey={activeTab} onChange={setTab} items={statementTabs} />
              {activeTab === 'statement' && (
                <div className={styles.statementBody}>
                  <MarkdownView source={item.contentMd} />
                </div>
              )}
              {activeTab === 'samples' && (
                <div className={styles.statementBody}>
                  {sampleTests.length === 0 ? (
                    <Empty description="Chưa có ví dụ công khai" />
                  ) : (
                    sampleTests.map((test, index) => (
                      <div key={index} className={styles.sampleRow}>
                        <div>
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{`Input ${index + 1}`}</Typography.Text>
                          <pre className={styles.sampleBox}>{test.input || '(trống)'}</pre>
                        </div>
                        <div>
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>Output</Typography.Text>
                          <pre className={styles.sampleBox}>{test.expected}</pre>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
              {activeTab === 'history' && (
                <Table<ProblemSubmissionSummary>
                  size="small"
                  rowKey="id"
                  pagination={false}
                  dataSource={submissionItems}
                  columns={[
                    {
                      title: 'Trạng thái',
                      dataIndex: 'status',
                      render: (status: ProblemSubmissionSummary['status']) => (
                        <Tag color={status === 'passed' ? 'success' : status === 'partial' ? 'warning' : 'error'}>
                          {status === 'passed' ? 'Đạt hết' : status === 'partial' ? 'Đạt một phần' : status === 'error' ? 'Lỗi' : 'Chưa đạt'}
                        </Tag>
                      ),
                    },
                    { title: 'Test', render: (_v, row) => `${row.passedCount}/${row.totalCount}` },
                    { title: 'Điểm', render: (_v, row) => `${row.score}/${row.maxScore}` },
                    {
                      title: 'Thời gian nộp',
                      dataIndex: 'createdAt',
                      render: (value: string) => new Date(value).toLocaleString('vi-VN'),
                    },
                  ]}
                />
              )}
              {activeTab === 'extra' && extraTab?.content}
            </Card>

            <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
              {liveDoc.peerCss && <style>{liveDoc.peerCss}</style>}
              <Card
                size="small"
                className={`${styles.code} ${activeTab !== 'code' ? styles.mobileHidden : ''}`}
                title={
                  <Space size={8} wrap style={{ fontSize: 12, fontWeight: 400 }}>
                    <Typography.Text strong style={{ fontSize: 13 }}>main.py</Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>Python 3</Typography.Text>
                    {classroomId && (
                      <Typography.Text style={{ fontSize: 12, color: liveDoc.connected ? token.colorSuccess : token.colorTextSecondary }}>
                        <span className={styles.liveDot} style={{ background: liveDoc.connected ? token.colorSuccess : token.colorTextQuaternary }} />
                        {liveDoc.connected ? 'Realtime' : 'Đang kết nối...'}
                      </Typography.Text>
                    )}
                    {classroomId && liveDoc.onlinePeers.length > 0 && (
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
                    )}
                  </Space>
                }
                extra={
                  <Space size={4}>
                    <Tooltip title="Khôi phục mẫu">
                      <Button size="small" type="text" icon={<RotateCcw size={14} />} aria-label="Khôi phục mẫu" onClick={resetToStarter} />
                    </Tooltip>
                    <Tooltip title="Sao chép code">
                      <Button
                        size="small"
                        type="text"
                        icon={<Copy size={14} />}
                        aria-label="Sao chép code"
                        onClick={() => {
                          void navigator.clipboard.writeText(getCurrentCode());
                          celebrate('Đã sao chép code! Tiếp tục viết thuật toán thôi!');
                        }}
                      />
                    </Tooltip>
                    <Button
                      size="small"
                      icon={<Play size={13} />}
                      loading={runMutation.isPending}
                      disabled={!code.trim() || submitMutation.isPending || liveDocNotReady}
                      onClick={() => runMutation.mutate({ code: getCurrentCode(), customInput })}
                    >
                      Chạy thử
                    </Button>
                    <Button
                      size="small"
                      type="primary"
                      icon={<Send size={13} />}
                      loading={submitMutation.isPending}
                      disabled={!code.trim() || runMutation.isPending || liveDocNotReady}
                      onClick={() => submitMutation.mutate(getCurrentCode())}
                    >
                      Nộp bài
                    </Button>
                  </Space>
                }
                styles={{ body: { padding: 0 } }}
              >
                {classroomId && liveDoc.loadError && (
                  <Alert
                    type="error"
                    showIcon
                    banner
                    title={liveDoc.loadError}
                    action={<Button size="small" onClick={liveDoc.retryLoad}>Thử lại</Button>}
                  />
                )}
                {classroomId && liveDoc.saveError && <Alert type="warning" showIcon banner title={liveDoc.saveError} />}
                {showCodeEditor ? (
                  classroomId ? (
                    <CodeEditor
                      key={`live-${classroomId}-${item.id}`}
                      language="python"
                      theme={mode === 'dark' ? 'vs-dark' : 'light'}
                      height={EDITOR_HEIGHT}
                      defaultValue={liveDoc.codeText}
                      // Chỉ cho gõ khi được sửa và Y.Doc đã nạp xong bản nháp, tránh mất chữ gõ sớm.
                      options={{ readOnly: !(liveDoc.canEdit && liveDoc.ready) }}
                      onMount={(editor, monaco) => liveDoc.handleEditorMount(editor, monaco)}
                    />
                  ) : (
                    <CodeEditor
                      key={`personal-${slug}`}
                      language="python"
                      theme={mode === 'dark' ? 'vs-dark' : 'light'}
                      height={EDITOR_HEIGHT}
                      value={code}
                      onChange={(value) => updateCodeDraft(value ?? '')}
                    />
                  )
                ) : (
                  <Skeleton active paragraph={{ rows: 8 }} style={{ padding: 12 }} />
                )}
                <div className={styles.codeFooter}>
                  <Input.TextArea
                    autoSize={{ minRows: 1, maxRows: 4 }}
                    value={customInput}
                    onChange={(event) => setCustomInput(event.target.value)}
                    placeholder="stdin khi chạy thử (tùy chọn, dùng cho input())"
                  />
                  <Space size={4} wrap>
                    <Button
                      size="small"
                      icon={<Lightbulb size={13} />}
                      loading={hintMutation.isPending}
                      onClick={() => hintMutation.mutate()}
                    >
                      Gợi ý sửa lỗi
                    </Button>
                    {item.tests.some((t) => t.visibility === 'sample') ? (
                      <Button size="small" icon={<Terminal size={13} />} onClick={insertQuickDebugCall}>
                        {item.judgeMode === 'stdin' ? 'Nạp input mẫu' : 'Chèn print kiểm tra'}
                      </Button>
                    ) : null}
                  </Space>
                </div>
              </Card>


              {hintResult && (
                <Card
                  size="small"
                  title={
                    <Space>
                      <Lightbulb size={16} color="#f59e0b" />
                      <span>Trợ giảng gợi ý từng bước</span>
                    </Space>
                  }
                  extra={<Button size="small" type="text" onClick={() => setHintResult(null)}>Đóng</Button>}
                  className={styles.screenOnly ?? ''}
                >
                  <Alert
                    type="info"
                    showIcon
                    title={hintResult.summary}
                    description={
                      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                        {hintResult.hints.map((hint, idx) => (
                          <li key={idx} style={{ marginBottom: 4 }}>{hint}</li>
                        ))}
                      </ul>
                    }
                  />
                </Card>
              )}

              {debugOutput && (
                <Card
                  size="small"
                  title="Bảng điều khiển Chạy thử (Run & Debug)"
                  className={styles.screenOnly ?? ''}
                >
                  <Alert
                    type={debugOutput.executed ? 'success' : 'error'}
                    showIcon
                    title={
                      debugOutput.executed
                        ? `Đã chạy xong mã Python (${debugOutput.durationMs}ms)`
                        : `Lỗi khi thực thi (${debugOutput.durationMs}ms)`
                    }
                    description={
                      <Space orientation="vertical" size={8} style={{ width: '100%' }}>
                        {debugOutput.error ? (
                          <Typography.Text type="danger">{debugOutput.error}</Typography.Text>
                        ) : null}
                        <pre className={styles.sample}>
                          {debugOutput.stdout.trim()
                            ? debugOutput.stdout
                            : '(Không có kết quả print ra màn hình — hãy dùng print(...) hoặc gọi hàm để kiểm tra)'}
                        </pre>
                      </Space>
                    }
                  />
                </Card>
              )}

              {submitFeedback && (
                <Card
                  size="small"
                  title="Kết quả chấm bài đã nộp"
                  className={styles.screenOnly ?? ''}
                >
                  <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                    <Alert
                      type={
                        submitFeedback.status === 'passed'
                          ? 'success'
                          : submitFeedback.status === 'partial'
                            ? 'warning'
                            : 'error'
                      }
                      showIcon
                      title={`Nộp bài: Đạt ${submitFeedback.passedCount}/${submitFeedback.totalCount} test (${submitFeedback.score}/${submitFeedback.maxScore} điểm) · ${submitFeedback.durationMs}ms`}
                      description={submitFeedback.compileError || undefined}
                    />
                    {submitFeedback.cases.map((testCase) => (
                      <Card
                        key={`${testCase.index}-${testCase.visibility}`}
                        size="small"
                        title={
                          <Space>
                            {testCase.passed ? (
                              <CheckCircle2 size={15} color="#10b981" />
                            ) : (
                              <XCircle size={15} color="#ef4444" />
                            )}
                            <span>{`Test #${testCase.index} (${testCase.visibility === 'sample' ? 'Mẫu' : 'Ẩn'})`}</span>
                            <Tag color={testCase.passed ? 'success' : 'error'}>
                              {testCase.passed ? 'Đạt' : 'Chưa đạt'}
                            </Tag>
                          </Space>
                        }
                      >
                        {testCase.visibility === 'hidden' && testCase.input === undefined ? (
                          <Typography.Text type="secondary">
                            {testCase.error || (testCase.passed ? 'Vượt qua test ẩn.' : 'Kết quả chưa khớp test ẩn.')}
                          </Typography.Text>
                        ) : (
                          <Descriptions
                            size="small"
                            column={1}
                            bordered
                            items={[
                              { key: 'in', label: 'Đầu vào', children: <pre className={styles.sample}>{testCase.input || '(trống)'}</pre> },
                              { key: 'exp', label: 'Mong đợi', children: <pre className={styles.sample}>{testCase.expected || '(trống)'}</pre> },
                              { key: 'act', label: 'Kết quả của bạn', children: <pre className={styles.sample}>{testCase.actual || '(trống)'}</pre> },
                              ...(testCase.stdout?.trim() ? [{ key: 'out', label: 'Stdout', children: <pre className={styles.sample}>{testCase.stdout}</pre> }] : []),
                              ...(testCase.error ? [{ key: 'err', label: 'Lỗi', children: <Typography.Text type="danger">{testCase.error}</Typography.Text> }] : []),
                            ]}
                          />
                        )}
                      </Card>
                    ))}
                  </Space>
                </Card>
              )}

            </Space>
          </div>

          {item.editable && item.teacherSolution && (
            <Card title="Tài liệu đáp án (chỉ giáo viên thấy)" className={styles.screenOnly ?? ''}>
              <SolutionPreview solution={item.teacherSolution} problemId={item.id} />
            </Card>
          )}
        </>
      )}
    </Space>
  );
}

/** Trang làm bài đầy đủ: điều hướng bài trước/sau, tiêu đề và phần thân làm bài. */
export function ProblemWorkspace({ slug, classroomId }: { slug: string; classroomId?: string | undefined }) {
  const enabled = supabaseConfigured && Boolean(process.env.NEXT_PUBLIC_API_URL);

  // Cùng query key với panel nên React Query dùng chung một lần tải.
  const problem = useQuery({
    queryKey: ['problem', slug],
    enabled,
    queryFn: () => apiRequest<ProblemDetail>(`/problems/${encodeURIComponent(slug)}`),
  });
  const item = problem.data?.data;
  const submissions = useQuery({
    queryKey: ['problem-submissions', item?.id],
    enabled: enabled && Boolean(item?.id),
    queryFn: () => apiRequest<ProblemSubmissionSummary[]>(`/problems/${encodeURIComponent(item!.id)}/submissions`),
  });
  const submissionItems = submissions.data?.data ?? [];

  const listQueryKey = classroomId ? `classroomId=${encodeURIComponent(classroomId)}&pageSize=50` : 'pageSize=50';
  const catalog = useQuery({
    queryKey: ['problem-nav', listQueryKey],
    enabled,
    queryFn: () => apiRequest<ProblemPage>(`/problems?${listQueryKey}`),
  });
  const navItems = catalog.data?.data.items ?? [];
  const currentIndex = navItems.findIndex((entry) => entry.slug === slug || entry.id === item?.id);
  const prevProblem = currentIndex > 0 ? navItems[currentIndex - 1] : null;
  const nextProblem = currentIndex >= 0 && currentIndex < navItems.length - 1 ? navItems[currentIndex + 1] : null;

  function problemLink(targetSlug: string) {
    return classroomId ? `/problems/${targetSlug}?classroomId=${encodeURIComponent(classroomId)}` : `/problems/${targetSlug}`;
  }

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <div className={styles.titleRow}>
        <Link href={classroomId ? `/classrooms/${classroomId}` : '/classrooms'} className={styles.screenOnly ?? ''}>
          <Button icon={<ArrowLeft size={15} />} aria-label="Quay lại lớp học" />
        </Link>
        <Typography.Title level={4} style={{ margin: 0 }}>{item?.title ?? 'Bài tập'}</Typography.Title>
        {item && (
          <>
            <Tag color={item.difficulty === 'easy' ? 'green' : item.difficulty === 'medium' ? 'orange' : 'red'}>
              {item.difficulty === 'easy' ? 'Dễ' : item.difficulty === 'medium' ? 'Trung bình' : 'Nâng cao'}
            </Tag>
            {submissionItems.some((s) => s.status === 'passed') ? (
              <Tag color="success">Đã đạt</Tag>
            ) : submissionItems.length > 0 ? (
              <Tag color="processing">Đã nộp {submissionItems.length} lần</Tag>
            ) : null}
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>
              {`${item.topic} · Phiên bản ${item.publishedVersion ?? item.currentVersion}`}
            </Typography.Text>
          </>
        )}
        <span className={styles.spacer} />
        <Space size={6} className={styles.screenOnly ?? ''}>
          {navItems.length > 0 && (
            <>
              <Tooltip title={prevProblem ? `Bài trước: ${prevProblem.title}` : 'Không có bài trước'}>
                {prevProblem ? (
                  <Link href={problemLink(prevProblem.slug)}>
                    <Button icon={<ChevronLeft size={16} />} aria-label="Bài trước" />
                  </Link>
                ) : (
                  <Button icon={<ChevronLeft size={16} />} disabled aria-label="Bài trước" />
                )}
              </Tooltip>
              {currentIndex >= 0 && (
                <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                  {`${currentIndex + 1} / ${navItems.length}`}
                </Typography.Text>
              )}
              <Tooltip title={nextProblem ? `Bài tiếp theo: ${nextProblem.title}` : 'Đã đến bài cuối'}>
                {nextProblem ? (
                  <Link href={problemLink(nextProblem.slug)}>
                    <Button icon={<ChevronRight size={16} />} aria-label="Bài tiếp theo" />
                  </Link>
                ) : (
                  <Button icon={<ChevronRight size={16} />} disabled aria-label="Bài tiếp theo" />
                )}
              </Tooltip>
            </>
          )}
          {item && (
            <Tooltip title="In đề">
              <Button icon={<Printer size={16} />} aria-label="In đề" onClick={() => window.print()} />
            </Tooltip>
          )}
        </Space>
      </div>

      {!enabled && <Alert type="warning" showIcon title="Cần đăng nhập để xem bài tập." />}
      <ProblemWorkspacePanel slug={slug} classroomId={classroomId} />
    </Space>
  );
}
