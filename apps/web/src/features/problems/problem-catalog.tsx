'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Empty, Input, Pagination, Result, Select, Space, Table, Tag } from 'antd';
import { Plus } from 'lucide-react';
import type {
  ClassroomTopicFilterInput,
  ClassroomTopicFilterState,
  ClassroomTopicOverview,
  ProblemPage,
  ProblemSummary,
  UserSummary,
} from '@starter/shared';
import { PageHeader } from '@starter/ui';
import { supabaseConfigured } from '../../lib/supabase/config';
import { apiRequest } from '../../services/api';

const difficultyNames = { easy: 'Dễ', medium: 'Trung bình', hard: 'Nâng cao' };
const statusNames = { draft: 'Bản nháp', published: 'Đã xuất bản', archived: 'Đã lưu trữ' };
const sortOptions = [
  { value: 'order_asc', label: 'Thứ tự bài (tăng dần)' },
  { value: 'order_desc', label: 'Thứ tự bài (giảm dần)' },
  { value: 'updated_desc', label: 'Mới cập nhật' },
  { value: 'difficulty_asc', label: 'Độ khó (Dễ → Khó)' },
  { value: 'difficulty_desc', label: 'Độ khó (Khó → Dễ)' },
];

function topicFilterSelectValue(filter?: ClassroomTopicFilterState): string | undefined {
  if (!filter || filter.mode === 'all') return undefined;
  if (filter.mode === 'unassigned') return 'unassigned';
  return filter.topicId ?? undefined;
}

/** Tiến độ của cả lớp theo từng bài; khi có, cột trạng thái hiển thị số học sinh đạt thay vì kết quả của người xem. */
export type CatalogClassProgress = {
  studentCount: number;
  byProblem: Map<string, { passed: number; attempted: number }>;
};

export function ProblemCatalog({
  teacher = false,
  classroomId,
  classProgress,
  openProblemHref,
}: {
  teacher?: boolean;
  classroomId?: string | undefined;
  classProgress?: CatalogClassProgress | undefined;
  /** Ghi đè đích của nút "Mở bài →" (giáo viên mở trang tổng hợp, focus vào câu được bấm). */
  openProblemHref?: ((item: ProblemSummary) => string) | undefined;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const [localFilters, setLocalFilters] = useState({ search: '', difficulty: '', sortBy: '', page: '1' });

  const enabled = supabaseConfigured && Boolean(process.env.NEXT_PUBLIC_API_URL);
  const inClassroom = Boolean(classroomId);

  const principal = useQuery({
    queryKey: ['me'],
    enabled: enabled && teacher,
    queryFn: () => apiRequest<UserSummary>('/auth/me'),
  });
  const canTeach = principal.data?.data.roles.some((role) => role === 'teacher' || role === 'admin');

  const topicOverview = useQuery({
    queryKey: ['classroom-topics', classroomId],
    enabled: enabled && inClassroom,
    queryFn: () => apiRequest<ClassroomTopicOverview>(`/classrooms/${classroomId}/topics`),
  });

  const persistedTopicFilter = useQuery({
    queryKey: ['classroom-topic-filter', classroomId],
    enabled: enabled && inClassroom,
    queryFn: () => apiRequest<ClassroomTopicFilterState>(`/classrooms/${classroomId}/topic-filter`),
  });

  const saveTopicFilter = useMutation({
    mutationFn: (input: ClassroomTopicFilterInput) =>
      apiRequest<ClassroomTopicFilterState>(`/classrooms/${classroomId}/topic-filter`, {
        method: 'PUT',
        body: JSON.stringify(input),
      }),
    onMutate: async (input) => {
      if (!classroomId) return;
      await queryClient.cancelQueries({ queryKey: ['classroom-topic-filter', classroomId] });
      const previous = queryClient.getQueryData(['classroom-topic-filter', classroomId]);
      queryClient.setQueryData(['classroom-topic-filter', classroomId], {
        success: true,
        data: {
          mode: input.mode,
          topicId: input.mode === 'topic' ? input.topicId : null,
          searchText: input.searchText,
        } satisfies ClassroomTopicFilterState,
      });
      setLocalFilters((current) => ({ ...current, page: '1' }));
      return { previous };
    },
    onError: (error, _input, context) => {
      if (classroomId && context?.previous) {
        queryClient.setQueryData(['classroom-topic-filter', classroomId], context.previous);
      }
      void message.error(error.message);
    },
    onSuccess: ({ data }) => {
      if (classroomId) {
        queryClient.setQueryData(['classroom-topic-filter', classroomId], { success: true, data });
      }
    },
  });

  const currentClassroomFilter = persistedTopicFilter.data?.data;
  const searchValue = inClassroom ? localFilters.search : (searchParams.get('search') ?? '');
  const topicValue = inClassroom ? '' : (searchParams.get('topic') ?? '');
  const topicIdValue = inClassroom ? (topicFilterSelectValue(currentClassroomFilter) ?? '') : '';
  const difficultyValue = inClassroom ? localFilters.difficulty : (searchParams.get('difficulty') ?? '');
  const sortByValue = inClassroom ? localFilters.sortBy : (searchParams.get('sortBy') ?? '');
  const pageValue = inClassroom ? localFilters.page : (searchParams.get('page') ?? '1');

  const params = new URLSearchParams();
  if (teacher) params.set('mine', 'true');
  if (classroomId) params.set('classroomId', classroomId);
  if (searchValue) params.set('search', searchValue);
  if (topicValue) params.set('topic', topicValue);
  if (topicIdValue) params.set('topicId', topicIdValue);
  if (difficultyValue) params.set('difficulty', difficultyValue);
  if (sortByValue) params.set('sortBy', sortByValue);
  if (pageValue && pageValue !== '1') params.set('page', pageValue);

  const filterReady = !inClassroom || Boolean(persistedTopicFilter.data) || Boolean(persistedTopicFilter.error);
  const problems = useQuery({
    queryKey: ['problems', params.toString()],
    enabled: enabled && (!teacher || Boolean(canTeach)) && filterReady,
    queryFn: () => apiRequest<ProblemPage>(`/problems?${params.toString()}`),
  });
  const page = problems.data?.data;

  function setFilter(key: 'search' | 'topic' | 'difficulty' | 'sortBy' | 'page', value: string) {
    if (inClassroom) {
      if (key === 'topic') return;
      setLocalFilters((current) => ({
        ...current,
        [key]: value,
        ...(key !== 'page' ? { page: '1' } : {}),
      }));
      return;
    }
    const next = new URLSearchParams(searchParams.toString());
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    router.replace(`${pathname}${next.size ? `?${next.toString()}` : ''}`);
  }

  function selectClassroomTopic(nextValue: string | undefined) {
    if (!nextValue) {
      saveTopicFilter.mutate({ mode: 'all', topicId: null, searchText: '' });
      return;
    }
    if (nextValue === 'unassigned') {
      saveTopicFilter.mutate({ mode: 'unassigned', topicId: null, searchText: '' });
      return;
    }
    saveTopicFilter.mutate({ mode: 'topic', topicId: nextValue, searchText: '' });
  }

  function problemHref(item: ProblemSummary) {
    if (teacher) return `/teacher/problems/${item.id}`;
    return classroomId ? `/problems/${item.slug}?classroomId=${encodeURIComponent(classroomId)}` : `/problems/${item.slug}`;
  }

  const topicOptions = [
    ...(topicOverview.data?.data.topics ?? []).map((topic) => ({
      value: topic.id,
      label: `${topic.name} (${topic.problemCount})`,
    })),
    ...((topicOverview.data?.data.unassignedCount ?? 0) > 0
      ? [{ value: 'unassigned', label: `Chưa phân chủ đề (${topicOverview.data?.data.unassignedCount ?? 0})` }]
      : []),
  ];

  if (teacher && !enabled) return <Alert type="warning" showIcon title="Cần cấu hình đăng nhập và API để quản lý bài." />;
  if (teacher && principal.isLoading) return <Card loading />;
  if (teacher && principal.error) return <Alert type="error" showIcon title="Không kiểm tra được quyền giáo viên" description={principal.error.message} action={<Button onClick={() => void principal.refetch()}>Thử lại</Button>} />;
  if (teacher && !canTeach) return <Result status="403" title="Chỉ giáo viên được quản lý bài" extra={<Link href="/classrooms">Về lớp học</Link>} />;

  return <Space orientation="vertical" size="large" style={{ width: '100%' }}>
    {!classroomId && (
      <PageHeader
        title={teacher ? 'Quản lý bài tập' : 'Kho bài tập'}
        description={teacher ? 'Soạn, lưu nháp, gán lớp được xem và xuất bản bài lập trình.' : 'Các bài tập được giao từ những lớp học bạn tham gia.'}
        extra={teacher ? <Link href="/teacher/problems/new"><Button type="primary" icon={<Plus size={16} />}>Tạo bài tập</Button></Link> : undefined}
      />
    )}
    {!enabled && <Alert type="warning" showIcon title="Cần cấu hình đăng nhập và API để xem bài tập." />}
    {problems.error && <Alert type="error" showIcon title="Không tải được bài tập" description={problems.error.message} action={<Button onClick={() => void problems.refetch()}>Thử lại</Button>} />}
    <Card>
      <Space wrap style={{ marginBottom: 18 }}>
        <Input.Search key={`search-${searchValue}`} defaultValue={searchValue} onSearch={(value) => setFilter('search', value.trim())} placeholder="Tìm tên hoặc mã bài" aria-label="Tìm bài tập" style={{ width: 250 }} />
        {inClassroom && (
          <Select
            showSearch
            allowClear
            optionFilterProp="label"
            placeholder="Chọn chủ đề lớp"
            aria-label="Chọn chủ đề lớp"
            loading={topicOverview.isLoading || persistedTopicFilter.isLoading}
            value={topicIdValue || undefined}
            onChange={(value) => selectClassroomTopic(value)}
            options={topicOptions}
            style={{ width: 230 }}
          />
        )}
        {!inClassroom && (
          <Input.Search
            key={`topic-${topicValue}`}
            allowClear
            defaultValue={topicValue}
            onSearch={(value) => setFilter('topic', value.trim())}
            placeholder="Chủ đề"
            aria-label="Lọc theo chủ đề"
            style={{ width: 200 }}
          />
        )}
        <Select allowClear placeholder="Độ khó" aria-label="Lọc theo độ khó" value={difficultyValue || undefined} onChange={(value) => setFilter('difficulty', value ?? '')} style={{ width: 150 }} options={Object.entries(difficultyNames).map(([value, label]) => ({ value, label }))} />
        <Select allowClear placeholder="Sắp xếp thứ tự" aria-label="Sắp xếp thứ tự bài" value={sortByValue || undefined} onChange={(value) => setFilter('sortBy', value ?? '')} style={{ width: 205 }} options={sortOptions} />
      </Space>
      <Table<ProblemSummary> rowKey="id" dataSource={page?.items ?? []} loading={problems.isLoading || (inClassroom && persistedTopicFilter.isLoading)} pagination={false} scroll={{ x: 720 }} locale={{ emptyText: <Empty description={teacher ? 'Chưa có bài tập. Hãy tạo bài đầu tiên.' : 'Không có bài tập phù hợp trong lớp này.'} /> }} columns={[
        { title: 'Bài tập', render: (_value, item) => <Space orientation="vertical" size={0}><Link href={problemHref(item)}><strong>{item.title}</strong></Link><span style={{ color: 'var(--school-muted)', fontSize: 12 }}>{item.slug}</span></Space> },
        {
          title: 'Chủ đề',
          render: (_value, item) =>
            inClassroom
              ? (item.classroomTopicName ? <Tag color="cyan">{item.classroomTopicName}</Tag> : <Tag>{item.topic || 'Chưa phân chủ đề'}</Tag>)
              : item.topic,
        },
        { title: 'Độ khó', dataIndex: 'difficulty', render: (value: ProblemSummary['difficulty']) => <Tag color={value === 'easy' ? 'green' : value === 'medium' ? 'orange' : 'red'}>{difficultyNames[value]}</Tag> },
        ...(teacher
          ? [{ title: 'Trạng thái', dataIndex: 'status', render: (value: ProblemSummary['status']) => <Tag>{statusNames[value]}</Tag> }]
          : classProgress
            ? [{
                title: 'Tiến độ lớp',
                render: (_value: unknown, item: ProblemSummary) => {
                  const progress = classProgress.byProblem.get(item.id) ?? { passed: 0, attempted: 0 };
                  const allPassed = classProgress.studentCount > 0 && progress.passed === classProgress.studentCount;
                  return <Tag color={allPassed ? 'success' : progress.passed > 0 ? 'blue' : 'default'}>{`Đạt ${progress.passed}/${classProgress.studentCount} HS`}</Tag>;
                },
              }]
          : [{
              title: 'Trạng thái',
              dataIndex: 'myStatus',
              render: (value: ProblemSummary['myStatus']) =>
                value === 'passed'
                  ? <Tag color="success">Đã đạt</Tag>
                  : value === 'attempted'
                    ? <Tag color="processing">Chưa đạt</Tag>
                    : <Tag>Chưa làm</Tag>,
            }]),
        { title: '', render: (_value, item) => <Link href={openProblemHref?.(item) ?? problemHref(item)}>{teacher ? 'Chỉnh sửa →' : 'Mở bài →'}</Link> },
      ]} />
      {(page?.total ?? 0) > (page?.pageSize ?? 12) && <Pagination style={{ marginTop: 20, textAlign: 'right' }} current={page?.page ?? 1} pageSize={page?.pageSize ?? 12} total={page?.total ?? 0} onChange={(nextPage) => setFilter('page', String(nextPage))} />}
    </Card>
  </Space>;
}
