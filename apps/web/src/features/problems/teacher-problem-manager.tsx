'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Empty,
  Form,
  Input,
  Modal,
  Pagination,
  Popconfirm,
  Result,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import { BookOpen, FolderPlus, Layers, ListPlus, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  classroomTopicInputSchema,
  type Classroom,
  type ClassroomTopic,
  type ClassroomTopicOverview,
  type ProblemPage,
  type ProblemSummary,
  type UserSummary,
} from '@starter/shared';
import { PageHeader } from '@starter/ui';
import { supabaseConfigured } from '../../lib/supabase/config';
import { apiRequest } from '../../services/api';
import {
  buildProblemQueryParams,
  createEmptyProblemFilters,
  PROBLEM_DIFFICULTY_NAMES,
  PROBLEM_STATUS_NAMES,
  ProblemFilterBar,
  type ProblemFilterState,
} from './problem-filter-bar';
import styles from '../classrooms/classrooms-panel.module.css';

type TopicModalState = { type: 'create' } | { type: 'edit'; topic: ClassroomTopic } | null;

/** Biểu mẫu tạo hoặc đổi tên chủ đề lớp, chỉ khởi tạo useForm khi Modal gắn vào DOM. */
function TopicModalForm({
  modalState,
  submitting,
  onCancel,
  onSubmit,
}: {
  modalState: Exclude<TopicModalState, null>;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (name: string) => void;
}) {
  const [form] = Form.useForm<{ name?: string }>();
  const initialName = modalState.type === 'edit' ? modalState.topic.name : '';

  return (
    <Form
      form={form}
      layout="vertical"
      initialValues={{ name: initialName }}
      onFinish={(values) => {
        const parsed = classroomTopicInputSchema.safeParse(values);
        if (!parsed.success) {
          form.setFields([{ name: 'name', errors: [parsed.error.issues[0]?.message ?? 'Tên chủ đề chưa hợp lệ'] }]);
          return;
        }
        onSubmit(parsed.data.name);
      }}
      style={{ marginTop: 12 }}
    >
      <Form.Item name="name" label="Tên chủ đề" required>
        <Input placeholder="Ví dụ: Vòng lặp for / while" maxLength={80} autoFocus />
      </Form.Item>
      <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
        <Button onClick={onCancel} disabled={submitting}>
          Hủy
        </Button>
        <Button type="primary" htmlType="submit" loading={submitting}>
          {modalState.type === 'edit' ? 'Lưu tên mới' : 'Tạo chủ đề'}
        </Button>
      </Space>
    </Form>
  );
}

/** Modal gán một bài tập chưa phân lớp vào lớp học và chủ đề tùy chọn. */
function QuickAssignClassroomModal({
  problem,
  classrooms,
  onClose,
  onAssigned,
}: {
  problem: ProblemSummary;
  classrooms: Classroom[];
  onClose: () => void;
  onAssigned: (classroomId: string) => Promise<void>;
}) {
  const { message } = App.useApp();
  const [classroomId, setClassroomId] = useState<string | undefined>(classrooms[0]?.id);
  const [topicId, setTopicId] = useState<string | null>(null);

  const topics = useQuery({
    queryKey: ['classroom-topics', classroomId],
    enabled: Boolean(classroomId),
    queryFn: () => apiRequest<ClassroomTopicOverview>(`/classrooms/${classroomId}/topics`),
  });

  const assign = useMutation({
    mutationFn: async () => {
      if (!classroomId) throw new Error('Vui lòng chọn lớp học.');
      await apiRequest(`/classrooms/${classroomId}/problems/topic`, {
        method: 'PUT',
        body: JSON.stringify({ problemId: problem.id, topicId }),
      });
      return classroomId;
    },
    onSuccess: async (targetClassroomId) => {
      await onAssigned(targetClassroomId);
      void message.success('Đã đưa bài tập vào lớp học');
      onClose();
    },
    onError: (error) => void message.error(error.message),
  });

  return (
    <Modal
      open
      title={`Gán bài "${problem.title}" vào lớp`}
      onCancel={onClose}
      onOk={() => assign.mutate()}
      okText="Xác nhận gán"
      cancelText="Hủy"
      confirmLoading={assign.isPending}
    >
      <Space orientation="vertical" size="middle" style={{ width: '100%', marginTop: 12 }}>
        <div>
          <Typography.Text strong>Chọn lớp học</Typography.Text>
          <Select
            style={{ width: '100%', marginTop: 6 }}
            placeholder="Chọn lớp học"
            value={classroomId}
            onChange={(value) => {
              setClassroomId(value);
              setTopicId(null);
            }}
            options={classrooms.map((item) => ({
              value: item.id,
              label: `${item.name} (${item.classCode})`,
            }))}
          />
        </div>
        <div>
          <Typography.Text strong>Chủ đề trong lớp (không bắt buộc)</Typography.Text>
          <Select
            allowClear
            style={{ width: '100%', marginTop: 6 }}
            placeholder="Để trống nếu chưa phân chủ đề"
            loading={topics.isLoading}
            value={topicId ?? undefined}
            onChange={(value) => setTopicId(value ?? null)}
            options={(topics.data?.data.topics ?? []).map((topic) => ({
              value: topic.id,
              label: topic.name,
            }))}
          />
        </div>
      </Space>
    </Modal>
  );
}

/** Giao diện Quản lý bài tập cho giáo viên: chọn lớp học -> quản lý chủ đề lớp & bài tập theo chủ đề. */
export function TeacherProblemManager() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const enabled = supabaseConfigured && Boolean(process.env.NEXT_PUBLIC_API_URL);

  const selectedClassroomId = searchParams.get('classroomId') ?? undefined;
  const selectedTopicParam = searchParams.get('topicId') ?? '';

  const [classroomFilters, setClassroomFilters] = useState<ProblemFilterState>(createEmptyProblemFilters);
  const [unassignedFilters, setUnassignedFilters] = useState<ProblemFilterState>(createEmptyProblemFilters);
  const [allMineFilters, setAllMineFilters] = useState<ProblemFilterState>(createEmptyProblemFilters);
  const [topicModal, setTopicModal] = useState<TopicModalState>(null);
  const [assignExistingOpen, setAssignExistingOpen] = useState(false);
  const [targetAssignTopicId, setTargetAssignTopicId] = useState<string | null>(null);
  const [existingSearch, setExistingSearch] = useState('');
  const [existingDifficulty, setExistingDifficulty] = useState('');
  const [quickAssignProblem, setQuickAssignProblem] = useState<ProblemSummary | null>(null);
  const [overviewTab, setOverviewTab] = useState('unassigned');

  const principal = useQuery({
    queryKey: ['me'],
    enabled,
    queryFn: () => apiRequest<UserSummary>('/auth/me'),
  });
  const canTeach = principal.data?.data.roles.some((role) => role === 'teacher' || role === 'admin');

  const classrooms = useQuery({
    queryKey: ['classrooms'],
    enabled: enabled && Boolean(canTeach),
    queryFn: () => apiRequest<Classroom[]>('/classrooms'),
  });

  const manageableClassrooms = (classrooms.data?.data ?? []).filter(
    (item) => item.memberStatus === 'owner' && item.status === 'active',
  );
  const selectedClassroom = (classrooms.data?.data ?? []).find((item) => item.id === selectedClassroomId);

  const topicOverview = useQuery({
    queryKey: ['classroom-topics', selectedClassroomId],
    enabled: enabled && Boolean(canTeach) && Boolean(selectedClassroomId),
    queryFn: () => apiRequest<ClassroomTopicOverview>(`/classrooms/${selectedClassroomId}/topics`),
  });

  const classroomProblemParams = buildProblemQueryParams(classroomFilters, {
    mine: 'true',
    classroomId: selectedClassroomId,
    topicId: selectedTopicParam || undefined,
  });

  const classroomProblems = useQuery({
    queryKey: ['problems', 'teacher-class', classroomProblemParams.toString()],
    enabled: enabled && Boolean(canTeach) && Boolean(selectedClassroomId),
    queryFn: () => apiRequest<ProblemPage>(`/problems?${classroomProblemParams.toString()}`),
  });

  const unassignedParams = buildProblemQueryParams(unassignedFilters, {
    mine: 'true',
    unassignedClassroom: 'true',
    pageSize: '12',
  });
  const unassignedProblems = useQuery({
    queryKey: ['problems', 'teacher-unassigned', unassignedParams.toString()],
    enabled: enabled && Boolean(canTeach) && !selectedClassroomId,
    queryFn: () => apiRequest<ProblemPage>(`/problems?${unassignedParams.toString()}`),
  });

  const allMineParams = buildProblemQueryParams(allMineFilters, {
    mine: 'true',
    pageSize: '12',
  });
  const allMineProblems = useQuery({
    queryKey: ['problems', 'teacher-all', allMineParams.toString()],
    enabled: enabled && Boolean(canTeach) && !selectedClassroomId,
    queryFn: () => apiRequest<ProblemPage>(`/problems?${allMineParams.toString()}`),
  });

  const modalMineParams = new URLSearchParams({ mine: 'true', pageSize: '50' });
  if (existingSearch.trim()) modalMineParams.set('search', existingSearch.trim());
  if (existingDifficulty) modalMineParams.set('difficulty', existingDifficulty);
  const modalMineProblems = useQuery({
    queryKey: ['problems', 'teacher-modal', modalMineParams.toString()],
    enabled: enabled && Boolean(canTeach) && Boolean(selectedClassroomId) && assignExistingOpen,
    queryFn: () => apiRequest<ProblemPage>(`/problems?${modalMineParams.toString()}`),
  });

  async function invalidateClassroomProblems(classroomId?: string) {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['problems'] }),
      ...(classroomId
        ? [queryClient.invalidateQueries({ queryKey: ['classroom-topics', classroomId] })]
        : []),
    ]);
  }

  const createTopic = useMutation({
    mutationFn: (name: string) =>
      apiRequest<ClassroomTopic>(`/classrooms/${selectedClassroomId}/topics`, {
        method: 'POST',
        body: JSON.stringify({ name }),
      }),
    onSuccess: async ({ data }) => {
      setTopicModal(null);
      await invalidateClassroomProblems(selectedClassroomId);
      void message.success('Đã tạo chủ đề mới');
      if (selectedClassroomId) {
        router.replace(`/teacher/problems?classroomId=${encodeURIComponent(selectedClassroomId)}&topicId=${encodeURIComponent(data.id)}`);
      }
    },
    onError: (error) => void message.error(error.message),
  });

  const renameTopic = useMutation({
    mutationFn: ({ topicId, name }: { topicId: string; name: string }) =>
      apiRequest<ClassroomTopic>(`/classrooms/${selectedClassroomId}/topics/${topicId}`, {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      }),
    onSuccess: async () => {
      setTopicModal(null);
      await invalidateClassroomProblems(selectedClassroomId);
      void message.success('Đã đổi tên chủ đề');
    },
    onError: (error) => void message.error(error.message),
  });

  const deleteTopic = useMutation({
    mutationFn: (topicId: string) =>
      apiRequest<void>(`/classrooms/${selectedClassroomId}/topics/${topicId}`, {
        method: 'DELETE',
      }),
    onSuccess: async (_data, deletedTopicId) => {
      await invalidateClassroomProblems(selectedClassroomId);
      if (selectedClassroomId && selectedTopicParam === deletedTopicId) {
        router.replace(`/teacher/problems?classroomId=${encodeURIComponent(selectedClassroomId)}`);
      }
      void message.success('Đã xóa chủ đề');
    },
    onError: (error) => void message.error(error.message),
  });

  const assignProblemTopic = useMutation({
    mutationFn: ({ problemId, topicId }: { problemId: string; topicId: string | null }) =>
      apiRequest(`/classrooms/${selectedClassroomId}/problems/topic`, {
        method: 'PUT',
        body: JSON.stringify({ problemId, topicId }),
      }),
    onSuccess: async () => {
      await invalidateClassroomProblems(selectedClassroomId);
      void message.success('Đã cập nhật chủ đề cho bài tập');
    },
    onError: (error) => void message.error(error.message),
  });

  const removeFromClassroom = useMutation({
    mutationFn: (problemId: string) =>
      apiRequest<void>(`/classrooms/${selectedClassroomId}/problems/${problemId}`, {
        method: 'DELETE',
      }),
    onSuccess: async () => {
      await invalidateClassroomProblems(selectedClassroomId);
      void message.success('Đã gỡ bài tập khỏi lớp');
    },
    onError: (error) => void message.error(error.message),
  });

  function selectTopicFilter(nextTopicId: string) {
    if (!selectedClassroomId) return;
    setClassroomFilters((prev) => ({ ...prev, page: 1 }));
    const next = new URLSearchParams({ classroomId: selectedClassroomId });
    if (nextTopicId) next.set('topicId', nextTopicId);
    router.replace(`/teacher/problems?${next.toString()}`);
  }

  if (!enabled) return <Alert type="warning" showIcon title="Cần cấu hình đăng nhập và API để quản lý bài." />;
  if (principal.isLoading) return <Card loading />;
  if (principal.error) {
    return (
      <Alert
        type="error"
        showIcon
        title="Không kiểm tra được quyền giáo viên"
        description={principal.error.message}
        action={<Button onClick={() => void principal.refetch()}>Thử lại</Button>}
      />
    );
  }
  if (!canTeach) {
    return (
      <Result
        status="403"
        title="Chỉ giáo viên được quản lý bài"
        extra={<Link href="/classrooms">Về lớp học</Link>}
      />
    );
  }

  if (!selectedClassroomId) {
    return (
      <Space orientation="vertical" size="large" style={{ width: '100%' }}>
        <PageHeader
          title="Quản lý bài tập"
          description="Chọn lớp học để tạo chủ đề và gán bài tập theo từng chủ đề của lớp."
          extra={
            <Link href="/teacher/problems/new">
              <Button type="primary" icon={<Plus size={16} />}>
                Tạo bài tập
              </Button>
            </Link>
          }
        />

        <Card title="Chọn lớp học để quản lý chủ đề & bài tập" loading={classrooms.isLoading}>
          {classrooms.error && (
            <Alert type="error" showIcon title="Không tải được danh sách lớp" description={classrooms.error.message} />
          )}
          {!classrooms.isLoading && manageableClassrooms.length === 0 ? (
            <Empty description="Bạn chưa quản lý lớp học nào.">
              <Link href="/classrooms">
                <Button type="primary">Đi tới Lớp học để tạo lớp</Button>
              </Link>
            </Empty>
          ) : (
            <div className={styles.grid}>
              {manageableClassrooms.map((classroom) => (
                <Link
                  key={classroom.id}
                  href={`/teacher/problems?classroomId=${encodeURIComponent(classroom.id)}`}
                  className={styles.cardLink ?? ''}
                >
                  <Card hoverable className={styles.classCard ?? ''}>
                    <span className={styles.classIcon}>
                      <BookOpen size={22} aria-hidden="true" />
                    </span>
                    <span className={styles.className}>{classroom.name}</span>
                    <Typography.Text type="secondary">
                      {classroom.classCode} · {classroom.schoolYear}
                    </Typography.Text>
                    <Typography.Text style={{ color: 'var(--school-accent)', marginTop: 8 }}>
                      Mở chủ đề & bài tập →
                    </Typography.Text>
                  </Card>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <Tabs
            activeKey={overviewTab}
            onChange={setOverviewTab}
            items={[
              {
                key: 'unassigned',
                label: `Kho bài chưa gán lớp (${unassignedProblems.data?.data.total ?? 0})`,
                children: (
                  <>
                    <ProblemFilterBar
                      value={unassignedFilters}
                      onChange={setUnassignedFilters}
                      includeArchivedStatus={false}
                      searchAriaLabel="Tìm bài chưa gán lớp"
                    />
                    <Table<ProblemSummary>
                      rowKey="id"
                      dataSource={unassignedProblems.data?.data.items ?? []}
                      loading={unassignedProblems.isLoading}
                      pagination={false}
                      scroll={{ x: 680 }}
                      locale={{ emptyText: <Empty description="Không có bài tập nào chưa gán lớp phù hợp." /> }}
                      columns={[
                        {
                          title: 'Bài tập',
                          render: (_v, item) => (
                            <Space orientation="vertical" size={0}>
                              <Link href={`/teacher/problems/${item.id}`}>
                                <strong>{item.title}</strong>
                              </Link>
                              <span style={{ color: 'var(--school-muted)', fontSize: 12 }}>{item.slug}</span>
                            </Space>
                          ),
                        },
                        { title: 'Chủ đề gốc', dataIndex: 'topic' },
                        {
                          title: 'Độ khó',
                          dataIndex: 'difficulty',
                          render: (value: ProblemSummary['difficulty']) => (
                            <Tag color={value === 'easy' ? 'green' : value === 'medium' ? 'orange' : 'red'}>
                              {PROBLEM_DIFFICULTY_NAMES[value]}
                            </Tag>
                          ),
                        },
                        {
                          title: 'Trạng thái',
                          dataIndex: 'status',
                          render: (value: ProblemSummary['status']) => <Tag>{PROBLEM_STATUS_NAMES[value]}</Tag>,
                        },
                        {
                          title: 'Thao tác',
                          render: (_v, item) => (
                            <Space size="small">
                              {manageableClassrooms.length > 0 && (
                                <Button size="small" onClick={() => setQuickAssignProblem(item)}>
                                  Gán vào lớp
                                </Button>
                              )}
                              <Link href={`/teacher/problems/${item.id}`}>Chỉnh sửa →</Link>
                            </Space>
                          ),
                        },
                      ]}
                    />
                    {(unassignedProblems.data?.data.total ?? 0) > (unassignedProblems.data?.data.pageSize ?? 12) && (
                      <Pagination
                        style={{ marginTop: 16, textAlign: 'right' }}
                        current={unassignedProblems.data?.data.page ?? 1}
                        pageSize={unassignedProblems.data?.data.pageSize ?? 12}
                        total={unassignedProblems.data?.data.total ?? 0}
                        onChange={(nextPage) => setUnassignedFilters((prev) => ({ ...prev, page: nextPage }))}
                      />
                    )}
                  </>
                ),
              },
              {
                key: 'all',
                label: `Tất cả bài của tôi (${allMineProblems.data?.data.total ?? 0})`,
                children: (
                  <>
                    <ProblemFilterBar
                      value={allMineFilters}
                      onChange={setAllMineFilters}
                      searchAriaLabel="Tìm trong tất cả bài của tôi"
                    />
                    <Table<ProblemSummary>
                      rowKey="id"
                      dataSource={allMineProblems.data?.data.items ?? []}
                      loading={allMineProblems.isLoading}
                      pagination={false}
                      scroll={{ x: 680 }}
                      locale={{ emptyText: <Empty description="Không tìm thấy bài tập phù hợp." /> }}
                      columns={[
                        {
                          title: 'Bài tập',
                          render: (_v, item) => (
                            <Space orientation="vertical" size={0}>
                              <Link href={`/teacher/problems/${item.id}`}>
                                <strong>{item.title}</strong>
                              </Link>
                              <span style={{ color: 'var(--school-muted)', fontSize: 12 }}>{item.slug}</span>
                            </Space>
                          ),
                        },
                        { title: 'Chủ đề gốc', dataIndex: 'topic' },
                        {
                          title: 'Độ khó',
                          dataIndex: 'difficulty',
                          render: (value: ProblemSummary['difficulty']) => (
                            <Tag color={value === 'easy' ? 'green' : value === 'medium' ? 'orange' : 'red'}>
                              {PROBLEM_DIFFICULTY_NAMES[value]}
                            </Tag>
                          ),
                        },
                        {
                          title: 'Trạng thái',
                          dataIndex: 'status',
                          render: (value: ProblemSummary['status']) => <Tag>{PROBLEM_STATUS_NAMES[value]}</Tag>,
                        },
                        {
                          title: '',
                          render: (_v, item) => <Link href={`/teacher/problems/${item.id}`}>Chỉnh sửa →</Link>,
                        },
                      ]}
                    />
                    {(allMineProblems.data?.data.total ?? 0) > (allMineProblems.data?.data.pageSize ?? 12) && (
                      <Pagination
                        style={{ marginTop: 16, textAlign: 'right' }}
                        current={allMineProblems.data?.data.page ?? 1}
                        pageSize={allMineProblems.data?.data.pageSize ?? 12}
                        total={allMineProblems.data?.data.total ?? 0}
                        onChange={(nextPage) => setAllMineFilters((prev) => ({ ...prev, page: nextPage }))}
                      />
                    )}
                  </>
                ),
              },
            ]}
          />
        </Card>

        {quickAssignProblem && (
          <QuickAssignClassroomModal
            problem={quickAssignProblem}
            classrooms={manageableClassrooms}
            onClose={() => setQuickAssignProblem(null)}
            onAssigned={async (targetClassroomId) => invalidateClassroomProblems(targetClassroomId)}
          />
        )}
      </Space>
    );
  }

  const overview = topicOverview.data?.data;
  const topics = overview?.topics ?? [];
  const createProblemHref =
    selectedTopicParam && selectedTopicParam !== 'unassigned'
      ? `/teacher/problems/new?classroomId=${encodeURIComponent(selectedClassroomId)}&topicId=${encodeURIComponent(selectedTopicParam)}`
      : `/teacher/problems/new?classroomId=${encodeURIComponent(selectedClassroomId)}`;

  return (
    <Space orientation="vertical" size="large" style={{ width: '100%' }}>
      <Link href="/teacher/problems">← Chọn lớp học khác</Link>
      <PageHeader
        title={selectedClassroom ? `${selectedClassroom.name} · Chủ đề & Bài tập` : 'Chủ đề & Bài tập lớp'}
        description={
          selectedClassroom
            ? `${selectedClassroom.classCode} · ${selectedClassroom.schoolYear} · ${topics.length} chủ đề · ${overview?.totalProblems ?? 0} bài tập`
            : 'Quản lý chủ đề và bài tập của lớp học.'
        }
        extra={
          <Space wrap>
            <Button icon={<FolderPlus size={16} />} onClick={() => setTopicModal({ type: 'create' })}>
              Tạo chủ đề
            </Button>
            <Button
              icon={<ListPlus size={16} />}
              onClick={() => {
                setTargetAssignTopicId(
                  selectedTopicParam && selectedTopicParam !== 'unassigned'
                    ? selectedTopicParam
                    : (topics[0]?.id ?? null),
                );
                setAssignExistingOpen(true);
              }}
            >
              Cho bài có sẵn vào chủ đề
            </Button>
            <Link href={createProblemHref}>
              <Button type="primary" icon={<Plus size={16} />}>
                Tạo bài mới
              </Button>
            </Link>
          </Space>
        }
      />

      {topicOverview.error && (
        <Alert type="error" showIcon title="Không tải được chủ đề lớp" description={topicOverview.error.message} />
      )}

      <Card
        title={
          <Space size="small">
            <Layers size={18} />
            <span>Chủ đề của lớp học</span>
          </Space>
        }
        loading={topicOverview.isLoading}
      >
        <Space wrap size="small">
          <Button
            type={selectedTopicParam === '' ? 'primary' : 'default'}
            onClick={() => selectTopicFilter('')}
          >
            Tất cả ({overview?.totalProblems ?? 0})
          </Button>
          {topics.map((topic) => (
            <Space.Compact key={topic.id}>
              <Button
                type={selectedTopicParam === topic.id ? 'primary' : 'default'}
                onClick={() => selectTopicFilter(topic.id)}
              >
                {topic.name} ({topic.problemCount})
              </Button>
              <Button
                aria-label={`Đổi tên chủ đề ${topic.name}`}
                icon={<Pencil size={14} />}
                onClick={() => setTopicModal({ type: 'edit', topic })}
              />
              <Popconfirm
                title={`Xóa chủ đề "${topic.name}"?`}
                description="Các bài tập trong chủ đề này vẫn ở trong lớp (Chưa phân chủ đề)."
                okText="Xóa"
                cancelText="Hủy"
                okButtonProps={{ danger: true, loading: deleteTopic.isPending }}
                onConfirm={() => deleteTopic.mutate(topic.id)}
              >
                <Button
                  danger
                  aria-label={`Xóa chủ đề ${topic.name}`}
                  icon={<Trash2 size={14} />}
                />
              </Popconfirm>
            </Space.Compact>
          ))}
          {((overview?.unassignedCount ?? 0) > 0 || selectedTopicParam === 'unassigned') && (
            <Button
              type={selectedTopicParam === 'unassigned' ? 'primary' : 'default'}
              onClick={() => selectTopicFilter('unassigned')}
            >
              Chưa phân chủ đề ({overview?.unassignedCount ?? 0})
            </Button>
          )}
        </Space>
        {topics.length === 0 && (
          <Typography.Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>
            Lớp này chưa có chủ đề nào. Bấm <strong>Tạo chủ đề</strong> để chia bài tập theo từng phần học.
          </Typography.Paragraph>
        )}
      </Card>

      <Card>
        <ProblemFilterBar
          value={classroomFilters}
          onChange={setClassroomFilters}
          showTopicInput={false}
          includeArchivedStatus={false}
          searchAriaLabel="Tìm bài tập trong lớp"
        />

        <Table<ProblemSummary>
          rowKey="id"
          dataSource={classroomProblems.data?.data.items ?? []}
          loading={classroomProblems.isLoading}
          pagination={false}
          scroll={{ x: 760 }}
          locale={{
            emptyText: (
              <Empty description="Chưa có bài tập nào trong mục này. Hãy tạo bài mới hoặc cho bài có sẵn vào chủ đề." />
            ),
          }}
          columns={[
            {
              title: 'Bài tập',
              render: (_v, item) => (
                <Space orientation="vertical" size={0}>
                  <Link href={`/teacher/problems/${item.id}`}>
                    <strong>{item.title}</strong>
                  </Link>
                  <span style={{ color: 'var(--school-muted)', fontSize: 12 }}>{item.slug}</span>
                </Space>
              ),
            },
            {
              title: 'Chủ đề trong lớp',
              render: (_v, item) => (
                <Select
                  size="small"
                  allowClear
                  placeholder="Chưa phân chủ đề"
                  style={{ minWidth: 180 }}
                  value={item.classroomTopicId ?? undefined}
                  disabled={assignProblemTopic.isPending}
                  onChange={(nextTopicId) =>
                    assignProblemTopic.mutate({
                      problemId: item.id,
                      topicId: nextTopicId ?? null,
                    })
                  }
                  options={topics.map((topic) => ({ value: topic.id, label: topic.name }))}
                />
              ),
            },
            {
              title: 'Độ khó',
              dataIndex: 'difficulty',
              render: (value: ProblemSummary['difficulty']) => (
                <Tag color={value === 'easy' ? 'green' : value === 'medium' ? 'orange' : 'red'}>
                  {PROBLEM_DIFFICULTY_NAMES[value]}
                </Tag>
              ),
            },
            {
              title: 'Trạng thái',
              dataIndex: 'status',
              render: (value: ProblemSummary['status']) => <Tag>{PROBLEM_STATUS_NAMES[value]}</Tag>,
            },
            {
              title: 'Thao tác',
              render: (_v, item) => (
                <Space size="small">
                  <Link href={`/teacher/problems/${item.id}`}>
                    <Button size="small">Chỉnh sửa</Button>
                  </Link>
                  <Popconfirm
                    title={`Gỡ "${item.title}" khỏi lớp này?`}
                    description="Bài tập vẫn được giữ lại trong kho bài cá nhân của bạn."
                    okText="Gỡ khỏi lớp"
                    cancelText="Hủy"
                    okButtonProps={{ danger: true, loading: removeFromClassroom.isPending }}
                    onConfirm={() => removeFromClassroom.mutate(item.id)}
                  >
                    <Button size="small" danger>
                      Gỡ khỏi lớp
                    </Button>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
        {(classroomProblems.data?.data.total ?? 0) > (classroomProblems.data?.data.pageSize ?? 12) && (
          <Pagination
            style={{ marginTop: 20, textAlign: 'right' }}
            current={classroomProblems.data?.data.page ?? 1}
            pageSize={classroomProblems.data?.data.pageSize ?? 12}
            total={classroomProblems.data?.data.total ?? 0}
            onChange={(nextPage) => setClassroomFilters((prev) => ({ ...prev, page: nextPage }))}
          />
        )}
      </Card>

      <Modal
        open={Boolean(topicModal)}
        title={topicModal?.type === 'edit' ? 'Đổi tên chủ đề' : 'Tạo chủ đề mới cho lớp'}
        onCancel={() => setTopicModal(null)}
        footer={null}
        destroyOnHidden
      >
        {topicModal && (
          <TopicModalForm
            key={topicModal.type === 'edit' ? topicModal.topic.id : 'create-topic'}
            modalState={topicModal}
            submitting={createTopic.isPending || renameTopic.isPending}
            onCancel={() => setTopicModal(null)}
            onSubmit={(name) => {
              if (topicModal.type === 'edit') {
                renameTopic.mutate({ topicId: topicModal.topic.id, name });
              } else {
                createTopic.mutate(name);
              }
            }}
          />
        )}
      </Modal>

      <Modal
        open={assignExistingOpen}
        title="Cho bài tập có sẵn vào chủ đề"
        onCancel={() => setAssignExistingOpen(false)}
        footer={null}
        width={760}
        destroyOnHidden
      >
        <Space orientation="vertical" size="middle" style={{ width: '100%', marginTop: 12 }}>
          <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
            <Space>
              <Typography.Text strong>Đưa vào chủ đề:</Typography.Text>
              <Select
                allowClear
                placeholder="Chưa phân chủ đề"
                style={{ minWidth: 220 }}
                value={targetAssignTopicId ?? undefined}
                onChange={(value) => setTargetAssignTopicId(value ?? null)}
                options={topics.map((topic) => ({ value: topic.id, label: topic.name }))}
              />
            </Space>
            <Space wrap>
              <Input.Search
                allowClear
                value={existingSearch}
                placeholder="Tìm bài trong kho của bạn..."
                onChange={(event) => setExistingSearch(event.target.value)}
                onSearch={(value) => setExistingSearch(value)}
                style={{ width: 230 }}
              />
              <Select
                allowClear
                placeholder="Độ khó"
                value={existingDifficulty || undefined}
                onChange={(value) => setExistingDifficulty(value ?? '')}
                style={{ width: 130 }}
                options={Object.entries(PROBLEM_DIFFICULTY_NAMES).map(([value, label]) => ({ value, label }))}
              />
            </Space>
          </Space>
          <Table<ProblemSummary>
            rowKey="id"
            size="small"
            dataSource={(modalMineProblems.data?.data.items ?? []).filter((item) => item.status !== 'archived')}
            loading={modalMineProblems.isLoading}
            pagination={{ pageSize: 8 }}
            locale={{ emptyText: <Empty description="Không tìm thấy bài tập phù hợp." /> }}
            columns={[
              {
                title: 'Bài tập',
                render: (_v, item) => (
                  <Space orientation="vertical" size={0}>
                    <strong>{item.title}</strong>
                    <span style={{ fontSize: 12, color: 'var(--school-muted)' }}>{item.slug}</span>
                  </Space>
                ),
              },
              {
                title: 'Trạng thái',
                dataIndex: 'status',
                render: (value: ProblemSummary['status']) => <Tag>{PROBLEM_STATUS_NAMES[value]}</Tag>,
              },
              {
                title: '',
                render: (_v, item) => (
                  <Button
                    size="small"
                    type="primary"
                    loading={assignProblemTopic.isPending}
                    onClick={() =>
                      assignProblemTopic.mutate({
                        problemId: item.id,
                        topicId: targetAssignTopicId,
                      })
                    }
                  >
                    Cho vào chủ đề
                  </Button>
                ),
              },
            ]}
          />
        </Space>
      </Modal>
    </Space>
  );
}
