'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Descriptions, Empty, Form, Input, Modal, Popconfirm, Select, Space, Table, Tabs, Tag, Typography } from 'antd';
import { Eye, Plus } from 'lucide-react';
import type { Classroom, ClassroomUpdate } from '@starter/shared';
import { classroomUpdateSchema } from '@starter/shared';
import { PageHeader } from '@starter/ui';
import { apiRequest } from '../../services/api';
import { supabaseConfigured } from '../../lib/supabase/config';
import { validationMessage } from '../../lib/validation-message';
import { accountName } from '@starter/shared';
import { ProblemCatalog } from '../problems/problem-catalog';
import { ClassroomFilesTab } from './classroom-files-tab';
import { ClassroomPracticeTab } from './classroom-practice-tab';
import { ClassroomResultsTab } from './classroom-results-tab';
import { classroomOverviewHref, summarizeClassProgress, useClassroomResults } from './classroom-problem-overview';

type Member = { userId: string; email: string; status: 'pending' | 'active' | 'rejected' | 'removed'; joinedAt: string | null; removedReason: string | null };

export function ClassroomDetail({ id }: { id: string }) {
  const [editOpen, setEditOpen] = useState(false);
  const [freshCode, setFreshCode] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [form] = Form.useForm<ClassroomUpdate>();
  const [removeForm] = Form.useForm<{ reason: string }>();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const enabled = supabaseConfigured && Boolean(process.env.NEXT_PUBLIC_API_URL);
  const classroom = useQuery({ queryKey: ['classroom', id], enabled, queryFn: () => apiRequest<Classroom>(`/classrooms/${id}`) });
  const item = classroom.data?.data;
  const canManage = item?.memberStatus === 'owner';
  const hasActiveAccess = Boolean(canManage || item?.memberStatus === 'active');

  // Giáo viên xem Kho bài tập cần thấy tiến độ của học sinh, không phải kết quả tự nộp của chính mình.
  const results = useClassroomResults(id, enabled && canManage);
  const classProgress = canManage && results.data ? summarizeClassProgress(results.data.data) : undefined;

  const members = useQuery({ queryKey: ['classroom-members', id], enabled: enabled && canManage, queryFn: () => apiRequest<Member[]>(`/classrooms/${id}/members`) });
  const update = useMutation({
    mutationFn: (input: ClassroomUpdate) => apiRequest<Classroom>(`/classrooms/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
    onSuccess: async () => { setEditOpen(false); await Promise.all([queryClient.invalidateQueries({ queryKey: ['classroom', id] }), queryClient.invalidateQueries({ queryKey: ['classrooms'] })]); void message.success('Đã cập nhật lớp'); },
    onError: (error) => void message.error(error.message),
  });
  const rotate = useMutation({
    mutationFn: () => apiRequest<{ joinCode: string }>(`/classrooms/${id}/rotate-code`, { method: 'POST' }),
    onSuccess: ({ data }) => setFreshCode(data.joinCode),
    onError: (error) => void message.error(error.message),
  });
  const changeMember = useMutation({
    mutationFn: ({ userId, status, reason }: { userId: string; status: 'active' | 'rejected' | 'removed'; reason?: string }) => apiRequest(`/classrooms/${id}/members/${userId}`, { method: 'PATCH', body: JSON.stringify({ status, reason }) }),
    onSuccess: async () => { setRemovingId(null); removeForm.resetFields(); await queryClient.invalidateQueries({ queryKey: ['classroom-members', id] }); void message.success('Đã cập nhật thành viên'); },
    onError: (error) => void message.error(error.message),
  });

  const tabs = [
    {
      key: 'problems',
      label: 'Kho bài tập',
      children: (
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
          {canManage && (
            <Space wrap>
              <Link href={`/teacher/problems/new?classroomId=${id}`}>
                <Button type="primary" icon={<Plus size={16} />}>Tạo bài cho lớp này</Button>
              </Link>
              <Link href={`/teacher/problems?classroomId=${id}`}>
                <Button>Quản lý & gán bài tập</Button>
              </Link>
              <Link href={classroomOverviewHref(id)}>
                <Button icon={<Eye size={16} />}>Xem tổng hợp</Button>
              </Link>
            </Space>
          )}
          <ProblemCatalog
            classroomId={id}
            classProgress={classProgress}
            openProblemHref={canManage ? (problem) => classroomOverviewHref(id, problem.id) : undefined}
          />
        </Space>
      ),
    },
    {
      key: 'files',
      label: 'Upload file (.md, .pdf, .docx)',
      children: <ClassroomFilesTab classroomId={id} canManage={canManage} />,
    },
    ...(canManage ? [{
      key: 'members',
      label: 'Thành viên',
      children: (
        <Card title="Thành viên lớp học">
          {members.error && <Alert type="error" showIcon title="Không tải được thành viên" description={members.error.message} action={<Button onClick={() => void members.refetch()}>Thử lại</Button>} />}
          <Table<Member> rowKey="userId" dataSource={members.data?.data ?? []} loading={members.isLoading} locale={{ emptyText: <Empty description="Chưa có học sinh" /> }} pagination={{ pageSize: 10 }} scroll={{ x: 600 }} columns={[
            { title: 'Tên đăng nhập', dataIndex: 'email', render: (email: string) => accountName(email) },
            { title: 'Trạng thái', dataIndex: 'status', render: (value: Member['status']) => <Tag>{value === 'active' ? 'Đang học' : value === 'pending' ? 'Chờ duyệt' : value === 'removed' ? 'Đã rời lớp' : 'Đã từ chối'}</Tag> },
            { title: 'Thao tác', render: (_value, member) => <Space wrap>
              {member.status === 'pending' && <><Button size="small" loading={changeMember.isPending} onClick={() => changeMember.mutate({ userId: member.userId, status: 'active' })}>Duyệt</Button><Button size="small" onClick={() => changeMember.mutate({ userId: member.userId, status: 'rejected' })}>Từ chối</Button></>}
              {member.status === 'active' && <Button size="small" danger onClick={() => setRemovingId(member.userId)}>Loại khỏi lớp</Button>}
            </Space> },
          ]} />
        </Card>
      ),
    }] : []),
    {
      key: 'practice',
      label: 'Luyện đề',
      children: <ClassroomPracticeTab classroomId={id} canManage={canManage} />,
    },
    ...(canManage ? [{
      key: 'results',
      label: 'Kết quả & Chấm bài',
      children: <ClassroomResultsTab classroomId={id} />,
    }] : []),
  ];

  return <Space orientation="vertical" size="large" style={{ width: '100%' }}>
    <Link href="/classrooms">← Tất cả lớp</Link>
    <PageHeader title={item?.name ?? 'Lớp học'} description={item ? `${item.classCode} · ${item.schoolYear}` : 'Đang tải thông tin lớp'} extra={canManage && item?.status === 'active' ? <Space wrap>
      <Button onClick={() => { form.setFieldsValue({ name: item.name, classCode: item.classCode, schoolYear: item.schoolYear, description: item.description, joinPolicy: item.joinPolicy }); setEditOpen(true); }}>Chỉnh sửa</Button>
      <Button loading={rotate.isPending} onClick={() => rotate.mutate()}>Đổi mã tham gia</Button>
      <Popconfirm title="Lưu trữ lớp này?" description="Học sinh sẽ không thể tham gia thêm." onConfirm={() => update.mutate({ status: 'archived' })}><Button danger>Lưu trữ</Button></Popconfirm>
    </Space> : undefined} />
    {!enabled && <Alert type="warning" showIcon title="Chưa cấu hình Supabase hoặc API" />}
    {classroom.error && <Alert type="error" showIcon title="Không mở được lớp" description={classroom.error.message} action={<Button onClick={() => void classroom.refetch()}>Thử lại</Button>} />}
    {classroom.isLoading && <Card loading />}
    {item && <>
      <Card>
        <Descriptions column={{ xs: 1, sm: 2 }} items={[
          { key: 'year', label: 'Niên khóa', children: item.schoolYear },
          { key: 'status', label: 'Trạng thái', children: <Tag>{item.status === 'active' ? 'Đang hoạt động' : 'Đã lưu trữ'}</Tag> },
          { key: 'membership', label: 'Quyền của bạn', children: item.memberStatus === 'owner' ? 'Giáo viên' : item.memberStatus === 'pending' ? 'Đang chờ duyệt' : 'Học sinh' },
          { key: 'policy', label: 'Tham gia', children: item.joinPolicy === 'open' ? 'Vào ngay' : 'Cần duyệt' },
        ]} />
        {item.description && <Typography.Paragraph style={{ marginTop: 12, marginBottom: 0 }}>{item.description}</Typography.Paragraph>}
      </Card>
      {item.memberStatus === 'pending' ? (
        <Alert
          type="info"
          showIcon
          title="Yêu cầu tham gia lớp đang chờ duyệt"
          description="Sau khi giáo viên duyệt bạn vào lớp, bạn sẽ truy cập được Kho bài tập, Tài liệu và Luyện đề."
        />
      ) : hasActiveAccess ? (
        <Tabs items={tabs} />
      ) : null}
    </>}
    <Modal title="Chỉnh sửa lớp" open={editOpen} onCancel={() => setEditOpen(false)} onOk={() => form.submit()} okButtonProps={{ loading: update.isPending }} destroyOnHidden>
      <Form form={form} layout="vertical" onFinish={(values) => {
        const parsed = classroomUpdateSchema.safeParse(values);
        if (!parsed.success) { form.setFields(parsed.error.issues.map((issue) => ({ name: issue.path[0] as keyof ClassroomUpdate, errors: [validationMessage(issue)] }))); return; }
        update.mutate(parsed.data);
      }}>
        <Form.Item name="name" label="Tên lớp" rules={[{ required: true }]}><Input maxLength={160} /></Form.Item>
        <Form.Item name="classCode" label="Mã lớp" rules={[{ required: true }]}><Input maxLength={32} /></Form.Item>
        <Form.Item name="schoolYear" label="Niên khóa" rules={[{ required: true }]}><Input maxLength={20} /></Form.Item>
        <Form.Item name="description" label="Mô tả"><Input.TextArea rows={3} maxLength={2000} /></Form.Item>
        <Form.Item name="joinPolicy" label="Cách tham gia"><Select options={[{ value: 'open', label: 'Vào ngay' }, { value: 'approval', label: 'Chờ duyệt' }]} /></Form.Item>
      </Form>
    </Modal>
    <Modal title="Loại học sinh khỏi lớp" open={removingId !== null} onCancel={() => setRemovingId(null)} onOk={() => removeForm.submit()} okButtonProps={{ danger: true, loading: changeMember.isPending }} destroyOnHidden>
      <Form form={removeForm} layout="vertical" onFinish={({ reason }) => { if (removingId) changeMember.mutate({ userId: removingId, status: 'removed', reason }); }}>
        <Form.Item name="reason" label="Lý do" rules={[{ required: true, whitespace: true, max: 500 }]}><Input.TextArea rows={3} maxLength={500} /></Form.Item>
      </Form>
    </Modal>
    <Modal title="Mã tham gia mới" open={freshCode !== null} onCancel={() => setFreshCode(null)} onOk={() => setFreshCode(null)} okText="Đã lưu mã" cancelButtonProps={{ style: { display: 'none' } }}>
      <Typography.Paragraph>Hãy sao chép mã này. Mã cũ đã hết hiệu lực và mã mới chỉ hiển thị một lần.</Typography.Paragraph>
      <Typography.Text copyable strong code>{freshCode}</Typography.Text>
    </Modal>
  </Space>;
}
