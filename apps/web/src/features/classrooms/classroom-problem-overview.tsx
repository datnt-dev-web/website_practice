'use client';

/**
 * Trang tổng hợp Kho bài tập cho giáo viên: gộp các bài của lớp vào một trang (10 câu/trang),
 * mỗi câu là một không gian làm bài realtime như trang làm bài, kèm tiến độ và code học sinh đã nộp.
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useIsFetching, useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Empty, Modal, Pagination, Result, Space, Tag, Typography } from 'antd';
import { ExternalLink, FileCode2 } from 'lucide-react';
import {
  accountName,
  type Classroom,
  type ClassroomResultsOverview,
  type ClassroomStudentProblemStatus,
  type ProblemPage,
  type ProblemSummary,
} from '@starter/shared';
import { PageHeader } from '@starter/ui';
import { CodeEditor } from '../../components/common/code-editor';
import { supabaseConfigured } from '../../lib/supabase/config';
import { useColorMode } from '../../providers/app-providers';
import { apiRequest } from '../../services/api';
import { ProblemWorkspacePanel } from '../problems/problem-workspace';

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

/** Đường dẫn mở trang tổng hợp, tùy chọn focus vào một câu. */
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

export function ClassroomProblemOverview({ classroomId, focus }: { classroomId: string; focus?: string | undefined }) {
  const enabled = supabaseConfigured && Boolean(process.env.NEXT_PUBLIC_API_URL);
  const { mode } = useColorMode();
  const [page, setPage] = useState<number | null>(null);
  const [codeView, setCodeView] = useState<CodeView | null>(null);
  const scrolledToFocus = useRef(false);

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

  const allProblems = problems.data ?? [];
  const focusIndex = focus ? allProblems.findIndex((p) => p.id === focus || p.slug === focus) : -1;
  const currentPage = page ?? (focusIndex >= 0 ? Math.floor(focusIndex / PROBLEMS_PER_PAGE) + 1 : 1);
  const pageStart = (currentPage - 1) * PROBLEMS_PER_PAGE;
  const pageItems = allProblems.slice(pageStart, pageStart + PROBLEMS_PER_PAGE);
  const focusedId = focusIndex >= 0 ? allProblems[focusIndex]?.id : undefined;

  // Chờ các đề trên trang tải xong rồi mới cuộn, để chiều cao các câu phía trên không còn thay đổi.
  const fetchingProblemDetails = useIsFetching({ queryKey: ['problem'] });
  useEffect(() => {
    if (scrolledToFocus.current || !focusedId || problems.isLoading || fetchingProblemDetails > 0) return;
    const target = document.getElementById(`overview-problem-${focusedId}`);
    if (!target) return;
    scrolledToFocus.current = true;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [focusedId, problems.isLoading, fetchingProblemDetails]);

  function changePage(next: number) {
    setPage(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const pagination = allProblems.length > PROBLEMS_PER_PAGE ? (
    <Pagination
      align="end"
      current={currentPage}
      pageSize={PROBLEMS_PER_PAGE}
      total={allProblems.length}
      showSizeChanger={false}
      onChange={changePage}
    />
  ) : null;

  if (classroom.data && !canManage) {
    return <Result status="403" title="Chỉ giáo viên của lớp được xem trang tổng hợp" extra={<Link href={`/classrooms/${classroomId}`}>Về lớp học</Link>} />;
  }

  return (
    <Space orientation="vertical" size="large" style={{ width: '100%' }}>
      <Link href={`/classrooms/${classroomId}`}>← Quay lại lớp học</Link>
      <PageHeader
        title="Tổng hợp Kho bài tập"
        description={
          classroom.data
            ? `${classroom.data.data.name} · ${allProblems.length} bài · ${summary?.studentCount ?? 0} học sinh đang học`
            : 'Đang tải thông tin lớp'
        }
      />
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

      {pagination}
      {pageItems.map((item) => {
        const progress = summary?.byProblem.get(item.id);
        const studentCount = summary?.studentCount ?? 0;
        return (
          <Card
            key={item.id}
            id={`overview-problem-${item.id}`}
            style={{ scrollMarginTop: 96 }}
            title={
              <Space wrap size={8}>
                <span>{item.title}</span>
                <Tag color={item.difficulty === 'easy' ? 'green' : item.difficulty === 'medium' ? 'orange' : 'red'}>
                  {difficultyNames[item.difficulty]}
                </Tag>
                {item.id === focusedId && <Tag color="gold">Đang mở</Tag>}
              </Space>
            }
            extra={
              <Link href={`/problems/${item.slug}?classroomId=${encodeURIComponent(classroomId)}`}>
                <Button size="small" icon={<ExternalLink size={13} />}>Trang riêng</Button>
              </Link>
            }
          >
            <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
              <ProblemWorkspacePanel slug={item.slug} classroomId={classroomId} compact />
              <Card
                size="small"
                title="Bài làm học sinh"
                extra={
                  progress ? (
                    <Space wrap size={4}>
                      <Tag color="success">{`Đạt ${progress.passed}`}</Tag>
                      <Tag color="processing">{`Chưa đạt ${progress.attempted}`}</Tag>
                      <Tag>{`Chưa làm ${Math.max(studentCount - progress.passed - progress.attempted, 0)}`}</Tag>
                    </Space>
                  ) : null
                }
              >
                <StudentSubmissions
                  overview={overview}
                  loading={results.isLoading}
                  problemId={item.id}
                  onView={(studentName, status) => setCodeView({ studentName, problemTitle: item.title, status })}
                />
              </Card>
            </Space>
          </Card>
        );
      })}
      {pagination}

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
