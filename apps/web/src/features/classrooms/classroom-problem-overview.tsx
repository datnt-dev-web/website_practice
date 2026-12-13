'use client';

/**
 * Trang tổng hợp Kho bài tập cho giáo viên: danh sách bài của lớp bên trái (kèm tiến độ), bên phải là một bài
 * đang chọn với không gian làm bài realtime như trang làm bài và code học sinh đã nộp.
 */

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Empty, Modal, Result, Segmented, Space, Tag, Typography, theme } from 'antd';
import { ArrowLeft, ChevronLeft, ChevronRight, ExternalLink, FileCode2, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Mở từ nút "Mở bài" (có focus) thì vào thẳng bài đó, danh sách đóng cho IDE rộng; vào trang trống thì mở danh sách.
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
  const focusItem = focus ? allProblems.find((p) => p.id === focus || p.slug === focus) : undefined;
  const selectedIndex = Math.max(
    allProblems.findIndex((p) => p.id === (selectedId ?? focusItem?.id)),
    0,
  );
  const selected = allProblems[selectedIndex];
  const passedCount = allProblems.filter((p) => progressState(summary?.byProblem.get(p.id), studentCount) === 'done').length;
  const visibleProblems = allProblems.filter((p) => {
    if (filter === 'all') return true;
    const done = progressState(summary?.byProblem.get(p.id), studentCount) === 'done';
    return filter === 'done' ? done : !done;
  });

  function selectProblem(id: string) {
    setSelectedId(id);
    setListOpen(false);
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

  const selectedProgress = selected ? summary?.byProblem.get(selected.id) : undefined;

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <div className={styles.titleRow}>
        <Link href={`/classrooms/${classroomId}`} aria-label="Quay lại lớp học">
          <Button icon={<ArrowLeft size={15} />} aria-label="Quay lại lớp học" />
        </Link>
        <Typography.Title level={4} style={{ margin: 0 }}>Tổng hợp Kho bài tập</Typography.Title>
        <Typography.Text type="secondary">
          {classroom.data
            ? `${classroom.data.data.name} · ${allProblems.length} bài · ${studentCount} học sinh${summary ? ` · đạt ${passedCount}/${allProblems.length}` : ''}`
            : 'Đang tải thông tin lớp'}
        </Typography.Text>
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

      {selected && (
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
                  const active = item.id === selected.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        className={styles.item}
                        aria-current={active ? 'true' : undefined}
                        style={active ? { background: token.colorPrimaryBg, color: token.colorPrimaryText } : undefined}
                        onClick={() => selectProblem(item.id)}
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
            <div className={styles.titleRow}>
              <Button
                icon={listOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
                onClick={() => setListOpen((open) => !open)}
                aria-expanded={listOpen}
              >
                {listOpen ? 'Ẩn danh sách' : `Danh sách bài (${allProblems.length})`}
              </Button>
              <Typography.Title level={5} style={{ margin: 0 }}>{selected.title}</Typography.Title>
              <Tag color={selected.difficulty === 'easy' ? 'green' : selected.difficulty === 'medium' ? 'orange' : 'red'}>
                {difficultyNames[selected.difficulty]}
              </Tag>
              <span className={styles.spacer} />
              <Button
                icon={<ChevronLeft size={15} />}
                aria-label="Bài trước"
                disabled={selectedIndex === 0}
                onClick={() => selectProblem(allProblems[selectedIndex - 1]!.id)}
              />
              <Typography.Text type="secondary">{`${selectedIndex + 1} / ${allProblems.length}`}</Typography.Text>
              <Button
                icon={<ChevronRight size={15} />}
                aria-label="Bài sau"
                disabled={selectedIndex >= allProblems.length - 1}
                onClick={() => selectProblem(allProblems[selectedIndex + 1]!.id)}
              />
              <Link href={`/problems/${selected.slug}?classroomId=${encodeURIComponent(classroomId)}`}>
                <Button icon={<ExternalLink size={13} />}>Trang riêng</Button>
              </Link>
            </div>

            <ProblemWorkspacePanel
              key={selected.slug}
              slug={selected.slug}
              classroomId={classroomId}
              compact
              extraTab={{
                label: 'Bài làm học sinh',
                content: (
                  <Space orientation="vertical" size={10} style={{ width: '100%' }}>
                    {selectedProgress ? (
                      <Space wrap size={4}>
                        <Tag color="success">{`Đạt ${selectedProgress.passed}`}</Tag>
                        <Tag color="processing">{`Chưa đạt ${selectedProgress.attempted}`}</Tag>
                        <Tag>{`Chưa làm ${Math.max(studentCount - selectedProgress.passed - selectedProgress.attempted, 0)}`}</Tag>
                      </Space>
                    ) : null}
                    <StudentSubmissions
                      overview={overview}
                      loading={results.isLoading}
                      problemId={selected.id}
                      onView={(studentName, status) => setCodeView({ studentName, problemTitle: selected.title, status })}
                    />
                  </Space>
                ),
              }}
            />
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
