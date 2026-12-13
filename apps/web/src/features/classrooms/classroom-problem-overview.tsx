'use client';

/**
 * Trang tổng hợp Kho bài tập cho giáo viên: gộp các bài của lớp vào một trang (10 câu/trang), mỗi câu là một
 * không gian làm bài realtime như trang làm bài kèm code học sinh đã nộp; danh sách bên trái để nhảy nhanh tới bài.
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useIsFetching, useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Empty, Modal, Pagination, Result, Segmented, Space, Tag, Typography, theme } from 'antd';
import { ArrowLeft, ExternalLink, FileCode2, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import {
  accountName,
  type Classroom,
  type ClassroomResultsOverview,
  type ClassroomStudentProblemStatus,
  type ProblemPage,
  type ProblemSummary,
} from '@starter/shared';
import { CodeEditor } from '../../components/common/code-editor';
import { supabaseConfigured } from '../../lib/supabase/config';
import { useColorMode } from '../../providers/app-providers';
import { apiRequest } from '../../services/api';
import { ProblemWorkspacePanel } from '../problems/problem-workspace';
import styles from './classroom-problem-overview.module.css';

/** Số câu hiển thị trên một trang tổng hợp. */
const PROBLEMS_PER_PAGE = 10;
/** Giới hạn pageSize của API danh sách bài (problemListQuerySchema). */
const API_MAX_PAGE_SIZE = 50;

const difficultyNames = { easy: 'Dễ', medium: 'Trung bình', hard: 'Nâng cao' } as const;

export type ProblemClassProgress = { passed: number; attempted: number };
export type ClassProgressSummary = { studentCount: number; byProblem: Map<string, ProblemClassProgress> };

/** Dùng chung query key với tab Kết quả & Chấm bài để các nơi chia sẻ cache. */
export function useClassroomResults(classroomId: string, enabled = true) {
  return useQuery({
    queryKey: ['classroom-results', classroomId],
    enabled,
    queryFn: () => apiRequest<ClassroomResultsOverview>(`/classrooms/${classroomId}/results`),
  });
}

/** Đếm số học sinh đạt / đã thử theo từng bài; "attempted" chỉ gồm em đã nộp nhưng chưa đạt. */
export function summarizeClassProgress(overview: ClassroomResultsOverview): ClassProgressSummary {
  const byProblem = new Map<string, ProblemClassProgress>();
  for (const problem of overview.problems) byProblem.set(problem.id, { passed: 0, attempted: 0 });
  for (const student of overview.students) {
    for (const status of Object.values(student.problemStatuses)) {
      const entry = byProblem.get(status.problemId);
      if (!entry) continue;
      if (status.status === 'passed') entry.passed += 1;
      else if (status.status === 'attempted') entry.attempted += 1;
    }
  }
  return { studentCount: overview.students.length, byProblem };
}

/** Đường dẫn mở trang tổng hợp, tùy chọn mở thẳng một bài. */
export function classroomOverviewHref(classroomId: string, focusProblemId?: string): string {
  const base = `/classrooms/${classroomId}/overview`;
  return focusProblemId ? `${base}?focus=${encodeURIComponent(focusProblemId)}` : base;
}

/** Lấy toàn bộ bài của lớp theo đúng thứ tự Kho bài tập, gom qua nhiều trang API. */
async function fetchAllClassroomProblems(classroomId: string): Promise<ProblemSummary[]> {
  const items: ProblemSummary[] = [];
  for (let page = 1; ; page += 1) {
    const params = new URLSearchParams({
      classroomId,
      sortBy: 'order_asc',
      pageSize: String(API_MAX_PAGE_SIZE),
      page: String(page),
    });
    const { data } = await apiRequest<ProblemPage>(`/problems?${params.toString()}`);
    items.push(...data.items);
    if (data.items.length === 0 || items.length >= data.total) return items;
  }
}

type CodeView = { studentName: string; problemTitle: string; status: ClassroomStudentProblemStatus };
type ProblemFilter = 'all' | 'todo' | 'done';
type ProgressState = 'done' | 'partial' | 'none';

/** Tình trạng của cả lớp với một bài: tất cả đạt / có em đã nộp hoặc đạt một phần / chưa ai làm. */
function progressState(progress: ProblemClassProgress | undefined, studentCount: number): ProgressState {
  if (!progress || studentCount === 0) return 'none';
  if (progress.passed >= studentCount) return 'done';
  return progress.passed + progress.attempted > 0 ? 'partial' : 'none';
}

/** Nhãn ngắn bên phải mỗi bài trong danh sách; lớp 1 học sinh thì không cần hiện tỉ lệ. */
function progressLabel(progress: ProblemClassProgress | undefined, studentCount: number): string {
  if (!progress || studentCount === 0) return '—';
  if (studentCount === 1) return progress.passed ? 'Đạt' : progress.attempted ? 'Chưa đạt' : '—';
  return `${progress.passed}/${studentCount}`;
}

export function ClassroomProblemOverview({ classroomId, focus }: { classroomId: string; focus?: string | undefined }) {
  const enabled = supabaseConfigured && Boolean(process.env.NEXT_PUBLIC_API_URL);
  const { mode } = useColorMode();
  const { token } = theme.useToken();
  const [page, setPage] = useState<number | null>(null);
  // Bài cần cuộn tới (từ nút "Mở bài" hoặc bấm trong danh sách); null khi đã cuộn xong.
  const scrollTargetRef = useRef<string | null>(focus ?? null);
  // Tăng mỗi lần bấm một bài để effect cuộn chạy lại, kể cả khi bấm lại đúng bài đang mở.
  const [jumpCount, setJumpCount] = useState(0);
  const [activeId, setActiveId] = useState<string | null>(null);
  // Vào từ nút "Mở bài" (có focus) thì danh sách đóng sẵn cho IDE rộng; vào trang trống thì mở danh sách.
  const [listOpen, setListOpen] = useState(!focus);
  const [filter, setFilter] = useState<ProblemFilter>('all');
  const [codeView, setCodeView] = useState<CodeView | null>(null);

  const classroom = useQuery({
    queryKey: ['classroom', classroomId],
    enabled,
    queryFn: () => apiRequest<Classroom>(`/classrooms/${classroomId}`),
  });
  const canManage = classroom.data?.data.memberStatus === 'owner';

  const problems = useQuery({
    queryKey: ['classroom-overview-problems', classroomId],
    enabled: enabled && canManage,
    queryFn: () => fetchAllClassroomProblems(classroomId),
  });
  const results = useClassroomResults(classroomId, enabled && canManage);
  const overview = results.data?.data;
  const summary = overview ? summarizeClassProgress(overview) : undefined;
  const studentCount = summary?.studentCount ?? 0;

  const allProblems = problems.data ?? [];
  const focusIndex = focus ? allProblems.findIndex((p) => p.id === focus || p.slug === focus) : -1;
  const currentPage = page ?? (focusIndex >= 0 ? Math.floor(focusIndex / PROBLEMS_PER_PAGE) + 1 : 1);
  const pageStart = (currentPage - 1) * PROBLEMS_PER_PAGE;
  const pageItems = allProblems.slice(pageStart, pageStart + PROBLEMS_PER_PAGE);
  const highlightedId = activeId ?? (focusIndex >= 0 ? allProblems[focusIndex]?.id : undefined);
  const passedCount = allProblems.filter((p) => progressState(summary?.byProblem.get(p.id), studentCount) === 'done').length;
  const visibleProblems = allProblems.filter((p) => {
    if (filter === 'all') return true;
    const done = progressState(summary?.byProblem.get(p.id), studentCount) === 'done';
    return filter === 'done' ? done : !done;
  });

  // Chờ các đề trên trang tải xong rồi mới cuộn, để chiều cao các câu phía trên không còn thay đổi.
  const fetchingProblemDetails = useIsFetching({ queryKey: ['problem'] });
  useEffect(() => {
    const wanted = scrollTargetRef.current;
    if (!wanted || problems.isLoading || fetchingProblemDetails > 0) return;
    const target = problems.data?.find((p) => p.id === wanted || p.slug === wanted);
    const element = target ? document.getElementById(`overview-problem-${target.id}`) : null;
    if (!element) return;
    scrollTargetRef.current = null;
    element.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [jumpCount, problems.data, problems.isLoading, fetchingProblemDetails, currentPage]);

  /** Nhảy tới một bài: sang đúng trang chứa bài, cuộn tới nó và đóng danh sách cho IDE rộng. */
  function jumpTo(id: string) {
    const index = allProblems.findIndex((p) => p.id === id);
    if (index < 0) return;
    setPage(Math.floor(index / PROBLEMS_PER_PAGE) + 1);
    setActiveId(id);
    scrollTargetRef.current = id;
    setJumpCount((count) => count + 1);
    setListOpen(false);
  }

  function changePage(next: number) {
    setPage(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const dotColor: Record<ProgressState, string> = {
    done: token.colorSuccess,
    partial: token.colorWarning,
    none: token.colorTextQuaternary,
  };

  if (classroom.data && !canManage) {
    return <Result status="403" title="Chỉ giáo viên của lớp được xem trang tổng hợp" extra={<Link href={`/classrooms/${classroomId}`}>Về lớp học</Link>} />;
  }

  const pagination = allProblems.length > PROBLEMS_PER_PAGE ? (
    <Pagination
      size="small"
      current={currentPage}
      pageSize={PROBLEMS_PER_PAGE}
      total={allProblems.length}
      showSizeChanger={false}
      onChange={changePage}
    />
  ) : null;

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <div className={styles.titleRow}>
        <Link href={`/classrooms/${classroomId}`}>
          <Button icon={<ArrowLeft size={15} />} aria-label="Quay lại lớp học" />
        </Link>
        <Typography.Title level={4} style={{ margin: 0 }}>Tổng hợp Kho bài tập</Typography.Title>
        <Typography.Text type="secondary">
          {classroom.data
            ? `${classroom.data.data.name} · ${allProblems.length} bài · ${studentCount} học sinh${summary ? ` · đạt ${passedCount}/${allProblems.length}` : ''}`
            : 'Đang tải thông tin lớp'}
        </Typography.Text>
        <span className={styles.spacer} />
        {allProblems.length > 0 && (
          <Button
            icon={listOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
            onClick={() => setListOpen((open) => !open)}
            aria-expanded={listOpen}
          >
            {listOpen ? 'Ẩn danh sách' : `Danh sách bài (${allProblems.length})`}
          </Button>
        )}
        {pagination}
      </div>

      {!enabled && <Alert type="warning" showIcon title="Chưa cấu hình Supabase hoặc API" />}
      {classroom.error && <Alert type="error" showIcon title="Không mở được lớp" description={classroom.error.message} />}
      {problems.error && (
        <Alert
          type="error"
          showIcon
          title="Không tải được danh sách bài"
          description={problems.error.message}
          action={<Button onClick={() => void problems.refetch()}>Thử lại</Button>}
        />
      )}
      {results.error && <Alert type="error" showIcon title="Không tải được tiến độ học sinh" description={results.error.message} />}
      {(classroom.isLoading || problems.isLoading) && <Card loading />}
      {problems.data && allProblems.length === 0 && <Empty description="Lớp chưa có bài tập." />}

      {pageItems.length > 0 && (
        <div className={styles.layout}>
          {listOpen && (
            <Card size="small" className={styles.sidebar ?? ''} styles={{ body: { padding: 8 } }}>
              <Segmented<ProblemFilter>
                block
                size="small"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: `Tất cả ${allProblems.length}` },
                  { value: 'todo', label: `Chưa đạt ${allProblems.length - passedCount}` },
                  { value: 'done', label: `Đã đạt ${passedCount}` },
                ]}
                style={{ marginBottom: 8 }}
              />
              <ul className={styles.list} aria-label="Danh sách bài">
                {visibleProblems.map((item) => {
                  const progress = summary?.byProblem.get(item.id);
                  const active = item.id === highlightedId;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        className={styles.item}
                        aria-current={active ? 'true' : undefined}
                        style={active ? { background: token.colorPrimaryBg, color: token.colorPrimaryText } : undefined}
                        onClick={() => jumpTo(item.id)}
                      >
                        <span className={styles.dot} style={{ background: dotColor[progressState(progress, studentCount)] }} />
                        <span className={styles.itemTitle} title={item.title}>{item.title}</span>
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          {progressLabel(progress, studentCount)}
                        </Typography.Text>
                      </button>
                    </li>
                  );
                })}
                {visibleProblems.length === 0 && (
                  <Typography.Text type="secondary" style={{ padding: 8 }}>Không có bài nào.</Typography.Text>
                )}
              </ul>
            </Card>
          )}

          <div className={styles.main}>
            {pageItems.map((item) => {
              const progress = summary?.byProblem.get(item.id);
              return (
                <section key={item.id} id={`overview-problem-${item.id}`} className={styles.problem}>
                  <div className={styles.titleRow}>
                    <Typography.Title level={5} style={{ margin: 0 }}>{item.title}</Typography.Title>
                    <Tag color={item.difficulty === 'easy' ? 'green' : item.difficulty === 'medium' ? 'orange' : 'red'}>
                      {difficultyNames[item.difficulty]}
                    </Tag>
                    {item.id === highlightedId && <Tag color="gold">Đang mở</Tag>}
                    <span className={styles.spacer} />
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      <span className={styles.dot} style={{ display: 'inline-block', marginRight: 6, background: dotColor[progressState(progress, studentCount)] }} />
                      {progressLabel(progress, studentCount)}
                    </Typography.Text>
                    <Link href={`/problems/${item.slug}?classroomId=${encodeURIComponent(classroomId)}`}>
                      <Button size="small" icon={<ExternalLink size={13} />}>Trang riêng</Button>
                    </Link>
                  </div>
                  <ProblemWorkspacePanel
                    slug={item.slug}
                    classroomId={classroomId}
                    compact
                    extraTab={{
                      label: 'Bài làm học sinh',
                      content: (
                        <Space orientation="vertical" size={10} style={{ width: '100%' }}>
                          {progress ? (
                            <Space wrap size={4}>
                              <Tag color="success">{`Đạt ${progress.passed}`}</Tag>
                              <Tag color="processing">{`Chưa đạt ${progress.attempted}`}</Tag>
                              <Tag>{`Chưa làm ${Math.max(studentCount - progress.passed - progress.attempted, 0)}`}</Tag>
                            </Space>
                          ) : null}
                          <StudentSubmissions
                            overview={overview}
                            loading={results.isLoading}
                            problemId={item.id}
                            onView={(studentName, status) => setCodeView({ studentName, problemTitle: item.title, status })}
                          />
                        </Space>
                      ),
                    }}
                  />
                </section>
              );
            })}
            {pagination && <div className={styles.footerPagination}>{pagination}</div>}
          </div>
        </div>
      )}

      <Modal
        open={Boolean(codeView)}
        title={codeView ? `${codeView.studentName} — ${codeView.problemTitle}` : ''}
        onCancel={() => setCodeView(null)}
        footer={<Button onClick={() => setCodeView(null)}>Đóng</Button>}
        width={760}
        destroyOnHidden
      >
        {codeView ? (
          <Space orientation="vertical" size={12} style={{ width: '100%' }}>
            <Space wrap>
              <Tag color={codeView.status.status === 'passed' ? 'success' : 'warning'}>
                {`Kết quả: ${codeView.status.passedCount}/${codeView.status.totalCount} test`}
              </Tag>
              {codeView.status.submittedAt ? (
                <Typography.Text type="secondary">
                  {`Nộp lúc ${new Date(codeView.status.submittedAt).toLocaleString('vi-VN')}`}
                </Typography.Text>
              ) : null}
            </Space>
            <CodeEditor
              language="python"
              height={360}
              theme={mode === 'dark' ? 'vs-dark' : 'light'}
              value={codeView.status.latestCode ?? ''}
              options={{ readOnly: true }}
            />
          </Space>
        ) : null}
      </Modal>
    </Space>
  );
}

function StudentSubmissions({
  overview,
  loading,
  problemId,
  onView,
}: {
  overview: ClassroomResultsOverview | undefined;
  loading: boolean;
  problemId: string;
  onView: (studentName: string, status: ClassroomStudentProblemStatus) => void;
}) {
  if (loading) return <Typography.Text type="secondary">Đang tải bài làm...</Typography.Text>;
  const students = overview?.students ?? [];
  if (students.length === 0) return <Typography.Text type="secondary">Chưa có học sinh đang học.</Typography.Text>;
  return (
    <Space wrap size={[8, 8]}>
      {students.map((student) => {
        const name = accountName(student.email);
        const status = student.problemStatuses[problemId];
        if (!status) return <Tag key={student.userId}>{`${name} · Chưa làm`}</Tag>;
        return (
          <Button
            key={student.userId}
            size="small"
            icon={<FileCode2 size={12} />}
            type={status.status === 'passed' ? 'default' : 'dashed'}
            onClick={() => onView(name, status)}
          >
            {`${name} · ${status.status === 'passed' ? 'Đạt' : 'Chưa đạt'} ${status.passedCount}/${status.totalCount}`}
          </Button>
        );
      })}
    </Space>
  );
}
