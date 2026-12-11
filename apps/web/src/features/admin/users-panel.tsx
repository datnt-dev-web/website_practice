'use client';

import { useState } from 'react';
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
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
} from 'antd';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
  accountName,
  createUserInputSchema,
  updateUserInputSchema,
  type CreateUserInput,
  type UpdateUserInput,
  type UserSummary,
} from '@starter/shared';
import { PageHeader } from '@starter/ui';
import { roleLabel } from '../../lib/role-label';
import { supabaseConfigured } from '../../lib/supabase/config';
import { apiRequest } from '../../services/api';

type UserModalState = { type: 'create' } | { type: 'edit'; user: UserSummary } | null;

type UserFormValues = {
  username?: string;
  password?: string;
  role?: 'member' | 'admin';
  teacher?: boolean;
};

type UserModalFormProps = {
  modalState: Exclude<UserModalState, null>;
  editingSelf: boolean;
  submitting: boolean;
  onCancel: () => void;
  onCreate: (input: CreateUserInput) => void;
  onUpdate: (id: string, input: UpdateUserInput) => void;
};

/** Biểu mẫu bên trong Modal chỉ khởi tạo useForm khi Modal thực sự gắn vào DOM. */
function UserModalForm({
  modalState,
  editingSelf,
  submitting,
  onCancel,
  onCreate,
  onUpdate,
}: UserModalFormProps) {
  const { message } = App.useApp();
  const [form] = Form.useForm<UserFormValues>();

  function applyFormIssues(issues: { path: PropertyKey[]; message: string }[]) {
    const fieldErrors: { name: keyof UserFormValues; errors: string[] }[] = [];
    for (const issue of issues) {
      const field = issue.path[0];
      if (field === 'username' || field === 'password' || field === 'role' || field === 'teacher') {
        fieldErrors.push({ name: field, errors: [issue.message] });
      } else {
        void message.error(issue.message);
      }
    }
    if (fieldErrors.length > 0) form.setFields(fieldErrors);
  }

  function submitForm(values: UserFormValues) {
    if (modalState.type === 'create') {
      const parsed = createUserInputSchema.safeParse(values);
      if (!parsed.success) {
        applyFormIssues(parsed.error.issues);
        return;
      }
      onCreate(parsed.data);
      return;
    }

    const patch: UpdateUserInput = {
      ...(values.username !== undefined ? { username: values.username } : {}),
      ...(values.role !== undefined ? { role: values.role } : {}),
      ...(values.teacher !== undefined ? { teacher: values.teacher } : {}),
      ...(values.password && values.password.length > 0 ? { password: values.password } : {}),
    };
    const parsed = updateUserInputSchema.safeParse(patch);
    if (!parsed.success) {
      applyFormIssues(parsed.error.issues);
      return;
    }
    onUpdate(modalState.user.id, parsed.data);
  }

  const initialValues: UserFormValues =
    modalState.type === 'edit'
      ? {
          username: accountName(modalState.user.email),
          password: '',
          role: modalState.user.role,
          teacher: modalState.user.roles.includes('teacher'),
        }
      : { username: '', password: '', role: 'member', teacher: false };

  return (
    <Form
      form={form}
      layout="vertical"
      initialValues={initialValues}
      onFinish={submitForm}
      style={{ marginTop: 16 }}
    >
      <Form.Item
        name="username"
        label="Tên đăng nhập"
        required
        extra="Chỉ dùng chữ cái không dấu, số, dấu chấm (.), gạch dưới (_) hoặc gạch ngang (-)."
      >
        <Input placeholder="Ví dụ: hs_an_11a1" autoComplete="off" />
      </Form.Item>

      <Form.Item
        name="password"
        label={modalState.type === 'edit' ? 'Mật khẩu mới (để trống nếu giữ nguyên)' : 'Mật khẩu'}
        required={modalState.type === 'create'}
        extra="Tối thiểu 6 ký tự. Quản trị viên có thể nhập mật khẩu mới khi học sinh quên mật khẩu."
      >
        <Input.Password
          placeholder={
            modalState.type === 'edit'
              ? 'Nhập mật khẩu mới nếu muốn đặt lại'
              : 'Nhập mật khẩu tối thiểu 6 ký tự'
          }
          autoComplete="new-password"
        />
      </Form.Item>

      <Form.Item name="role" label="Loại tài khoản" required>
        <Select
          disabled={editingSelf}
          options={[
            { value: 'member', label: 'Học sinh / Thành viên' },
            { value: 'admin', label: 'Quản trị viên' },
          ]}
        />
      </Form.Item>

      <Form.Item name="teacher" label="Quyền giáo viên" valuePropName="checked">
        <Switch />
      </Form.Item>

      <Space style={{ width: '100%', justifyContent: 'flex-end', marginTop: 8 }}>
        <Button onClick={onCancel} disabled={submitting}>
          Hủy
        </Button>
        <Button type="primary" htmlType="submit" loading={submitting}>
          {modalState.type === 'edit' ? 'Lưu thay đổi' : 'Tạo tài khoản'}
        </Button>
      </Space>
    </Form>
  );
}

/** Giao diện quản trị tài khoản nội bộ: tạo, sửa, đặt lại mật khẩu, xóa và cấp quyền giáo viên. */
export function UsersPanel() {
  const enabled = supabaseConfigured && Boolean(process.env.NEXT_PUBLIC_API_URL);
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [modalState, setModalState] = useState<UserModalState>(null);

  const principal = useQuery({
    queryKey: ['me'],
    enabled,
    queryFn: () => apiRequest<UserSummary>('/auth/me'),
  });
  const currentUserId = principal.data?.data.id;
  const isAdmin = principal.data?.data.roles.includes('admin');

  const users = useQuery({
    queryKey: ['admin-users'],
    enabled: enabled && Boolean(isAdmin),
    queryFn: () => apiRequest<UserSummary[]>('/users'),
  });

  async function refreshUsers() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-users'] }),
      queryClient.invalidateQueries({ queryKey: ['me'] }),
    ]);
  }

  const teacherRole = useMutation({
    mutationFn: ({ id, enabled: teacherEnabled }: { id: string; enabled: boolean }) =>
      apiRequest(`/users/${id}/teacher-role`, {
        method: 'PUT',
        body: JSON.stringify({ enabled: teacherEnabled }),
      }),
    onSuccess: async () => {
      await refreshUsers();
      void message.success('Đã cập nhật quyền giáo viên');
    },
    onError: (error) => void message.error(error.message),
  });

  const createUser = useMutation({
    mutationFn: (input: CreateUserInput) =>
      apiRequest<UserSummary>('/users', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: async () => {
      setModalState(null);
      await refreshUsers();
      void message.success('Đã tạo tài khoản mới');
    },
    onError: (error) => void message.error(error.message),
  });

  const updateUser = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateUserInput }) =>
      apiRequest<UserSummary>(`/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    onSuccess: async () => {
      setModalState(null);
      await refreshUsers();
      void message.success('Đã cập nhật tài khoản');
    },
    onError: (error) => void message.error(error.message),
  });

  const deleteUser = useMutation({
    mutationFn: (id: string) => apiRequest<void>(`/users/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await refreshUsers();
      void message.success('Đã xóa tài khoản');
    },
    onError: (error) => void message.error(error.message),
  });

  const normalizedSearch = search.trim().toLowerCase();
  const filteredUsers = (users.data?.data ?? []).filter((user) =>
    normalizedSearch ? accountName(user.email).toLowerCase().includes(normalizedSearch) : true,
  );
  const editingSelf = modalState?.type === 'edit' && modalState.user.id === currentUserId;
  const submitting = createUser.isPending || updateUser.isPending;

  return (
    <Space orientation="vertical" size="large" style={{ width: '100%' }}>
      <PageHeader
        title="Tài khoản"
        description="Tạo, chỉnh sửa, đặt lại mật khẩu, xóa tài khoản nội bộ và quản trị quyền giáo viên."
        extra={
          isAdmin ? (
            <Button type="primary" icon={<Plus size={16} />} onClick={() => setModalState({ type: 'create' })}>
              Tạo tài khoản
            </Button>
          ) : undefined
        }
      />
      {!enabled && <Alert type="warning" showIcon title="Chưa cấu hình Supabase hoặc API" />}
      {principal.error && (
        <Alert
          type="error"
          showIcon
          title="Không tải được quyền tài khoản"
          description={principal.error.message}
        />
      )}
      {principal.data && !isAdmin && (
        <Alert type="error" showIcon title="Bạn không có quyền xem trang này" />
      )}
      {users.error && (
        <Alert
          type="error"
          showIcon
          title="Không tải được tài khoản"
          description={users.error.message}
        />
      )}
      {isAdmin && (
        <Card>
          <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
            <Input
              allowClear
              prefix={<Search size={16} />}
              placeholder="Tìm theo tên đăng nhập..."
              aria-label="Tìm tài khoản"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              style={{ maxWidth: 320 }}
            />
            <Table<UserSummary>
              rowKey="id"
              dataSource={filteredUsers}
              loading={users.isLoading}
              locale={{ emptyText: <Empty description="Chưa có tài khoản phù hợp" /> }}
              pagination={{ pageSize: 10 }}
              scroll={{ x: 720 }}
              columns={[
                {
                  title: 'Tên đăng nhập',
                  dataIndex: 'email',
                  render: (value: string, user) => (
                    <Space size="small">
                      <Typography.Text>{accountName(value)}</Typography.Text>
                      {user.id === currentUserId && <Tag color="blue">Bạn</Tag>}
                    </Space>
                  ),
                },
                {
                  title: 'Vai trò',
                  render: (_value, user) => (
                    <Space wrap>
                      {user.roles.map((role) => (
                        <Tag key={role}>{roleLabel(role)}</Tag>
                      ))}
                    </Space>
                  ),
                },
                {
                  title: 'Giáo viên',
                  render: (_value, user) => (
                    <Switch
                      aria-label={`Quyền giáo viên của ${accountName(user.email)}`}
                      checked={user.roles.includes('teacher')}
                      loading={teacherRole.isPending}
                      disabled={teacherRole.isPending || deleteUser.isPending}
                      onChange={(checked) => teacherRole.mutate({ id: user.id, enabled: checked })}
                    />
                  ),
                },
                {
                  title: 'Thao tác',
                  render: (_value, user) => (
                    <Space size="small">
                      <Button
                        size="small"
                        icon={<Pencil size={14} />}
                        onClick={() => setModalState({ type: 'edit', user })}
                      >
                        Sửa
                      </Button>
                      <Popconfirm
                        title={`Xóa tài khoản ${accountName(user.email)}?`}
                        description="Tài khoản sẽ bị xóa vĩnh viễn và gỡ khỏi các lớp học đang tham gia."
                        okText="Xóa"
                        cancelText="Hủy"
                        okButtonProps={{ danger: true, loading: deleteUser.isPending }}
                        disabled={user.id === currentUserId}
                        onConfirm={() => deleteUser.mutate(user.id)}
                      >
                        <Button
                          size="small"
                          danger
                          icon={<Trash2 size={14} />}
                          disabled={user.id === currentUserId || deleteUser.isPending}
                        >
                          Xóa
                        </Button>
                      </Popconfirm>
                    </Space>
                  ),
                },
              ]}
            />
          </Space>
        </Card>
      )}

      <Modal
        open={Boolean(modalState)}
        title={
          modalState?.type === 'edit'
            ? `Chỉnh sửa tài khoản: ${accountName(modalState.user.email)}`
            : 'Tạo tài khoản nội bộ'
        }
        onCancel={() => setModalState(null)}
        footer={null}
        destroyOnHidden
      >
        {modalState && (
          <UserModalForm
            key={modalState.type === 'edit' ? modalState.user.id : 'create'}
            modalState={modalState}
            editingSelf={editingSelf}
            submitting={submitting}
            onCancel={() => setModalState(null)}
            onCreate={(input) => createUser.mutate(input)}
            onUpdate={(id, input) => updateUser.mutate({ id, input })}
          />
        )}
      </Modal>
    </Space>
  );
}
