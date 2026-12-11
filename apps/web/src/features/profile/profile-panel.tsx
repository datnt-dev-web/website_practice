'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, App, Button, Card, Descriptions, Form, Input, Skeleton, Space } from 'antd';
import { accountName, changePasswordInputSchema, type ChangePasswordInput, type UserSummary } from '@starter/shared';
import { PageHeader } from '@starter/ui';
import { roleLabel } from '../../lib/role-label';
import { getSupabaseBrowser } from '../../lib/supabase/browser';
import { supabaseConfigured } from '../../lib/supabase/config';
import { apiRequest } from '../../services/api';

type ChangePasswordFormValues = {
  currentPassword?: string;
  newPassword?: string;
  confirmPassword?: string;
};

/** Trang hồ sơ cá nhân hiển thị thông tin tài khoản và cho phép tự đổi mật khẩu. */
export function ProfilePanel() {
  const enabled = supabaseConfigured && Boolean(process.env.NEXT_PUBLIC_API_URL);
  const { message } = App.useApp();
  const [form] = Form.useForm<ChangePasswordFormValues>();

  const { data, error, isLoading } = useQuery({
    queryKey: ['me'],
    queryFn: () => apiRequest<UserSummary>('/auth/me'),
    enabled,
  });

  const changePassword = useMutation({
    mutationFn: async (input: ChangePasswordInput) => {
      await apiRequest<{ changed: boolean }>('/users/me/password', {
        method: 'PUT',
        body: JSON.stringify(input),
      });
      // Làm mới phiên đăng nhập trình duyệt sau khi đổi mật khẩu trên máy chủ.
      if (data?.data.email) {
        await getSupabaseBrowser()
          .auth.signInWithPassword({ email: data.data.email, password: input.newPassword })
          .catch(() => undefined);
      }
    },
    onSuccess: () => {
      form.resetFields();
      void message.success('Đã đổi mật khẩu thành công');
    },
    onError: (cause) => void message.error(cause.message),
  });

  function submitPassword(values: ChangePasswordFormValues) {
    if (values.newPassword !== values.confirmPassword) {
      form.setFields([{ name: ['confirmPassword'], errors: ['Xác nhận mật khẩu chưa khớp'] }]);
      return;
    }
    const parsed = changePasswordInputSchema.safeParse({
      currentPassword: values.currentPassword,
      newPassword: values.newPassword,
    });
    if (!parsed.success) {
      const fieldErrors: { name: keyof ChangePasswordFormValues; errors: string[] }[] = [];
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === 'currentPassword' || field === 'newPassword' || field === 'confirmPassword') {
          fieldErrors.push({ name: field, errors: [issue.message] });
        } else {
          void message.error(issue.message);
        }
      }
      if (fieldErrors.length > 0) form.setFields(fieldErrors);
      return;
    }
    changePassword.mutate(parsed.data);
  }

  return (
    <Space orientation="vertical" size="large" style={{ width: '100%' }}>
      <PageHeader
        title="Hồ sơ của tôi"
        description="Thông tin tài khoản, vai trò và bảo mật mật khẩu của bạn trong CodeLab."
      />
      <Card>
        {isLoading ? (
          <Skeleton active />
        ) : error ? (
          <Alert type="error" title={error.message} />
        ) : data ? (
          <Descriptions
            column={1}
            items={[
              { key: 'username', label: 'Tên đăng nhập', children: accountName(data.data.email) },
              { key: 'role', label: 'Vai trò', children: data.data.roles.map(roleLabel).join(', ') },
              { key: 'id', label: 'Mã tài khoản', children: data.data.id },
            ]}
          />
        ) : (
          <Alert type="info" title="Hãy cấu hình Supabase và API để xem hồ sơ của bạn." />
        )}
      </Card>

      {data && (
        <Card title="Đổi mật khẩu">
          <Form
            form={form}
            layout="vertical"
            style={{ maxWidth: 420 }}
            onFinish={submitPassword}
          >
            <Form.Item name="currentPassword" label="Mật khẩu hiện tại" required>
              <Input.Password
                autoComplete="current-password"
                placeholder="Nhập mật khẩu hiện tại"
              />
            </Form.Item>
            <Form.Item
              name="newPassword"
              label="Mật khẩu mới"
              required
              extra="Tối thiểu 6 ký tự và khác mật khẩu hiện tại."
            >
              <Input.Password
                autoComplete="new-password"
                placeholder="Nhập mật khẩu mới"
              />
            </Form.Item>
            <Form.Item name="confirmPassword" label="Xác nhận mật khẩu mới" required>
              <Input.Password
                autoComplete="new-password"
                placeholder="Nhập lại mật khẩu mới"
              />
            </Form.Item>
            <Button type="primary" htmlType="submit" loading={changePassword.isPending}>
              Cập nhật mật khẩu
            </Button>
          </Form>
        </Card>
      )}
    </Space>
  );
}
