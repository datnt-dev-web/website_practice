import { describe, expect, it } from 'vitest';
import {
  changePasswordInputSchema,
  createUserInputSchema,
  updateUserInputSchema,
} from './user.js';

describe('user contracts', () => {
  it('chuẩn hóa tên đăng nhập viết hoa và kiểm tra định dạng', () => {
    const parsed = createUserInputSchema.parse({
      username: '  HocSinh_11A1  ',
      password: 'secret123',
    });
    expect(parsed).toEqual({
      username: 'hocsinh_11a1',
      password: 'secret123',
      role: 'member',
      teacher: false,
    });
    expect(
      createUserInputSchema.safeParse({ username: 'hs@bad', password: 'secret123' }).success,
    ).toBe(false);
  });

  it('từ chối cập nhật rỗng và mật khẩu ngắn hơn 6 ký tự', () => {
    expect(updateUserInputSchema.safeParse({}).success).toBe(false);
    expect(updateUserInputSchema.safeParse({ password: '123' }).success).toBe(false);
    expect(updateUserInputSchema.safeParse({ password: 'newpass123' }).success).toBe(true);
  });

  it('yêu cầu mật khẩu mới khác mật khẩu hiện tại khi tự đổi mật khẩu', () => {
    expect(
      changePasswordInputSchema.safeParse({
        currentPassword: 'samepassword',
        newPassword: 'samepassword',
      }).success,
    ).toBe(false);
    expect(
      changePasswordInputSchema.safeParse({
        currentPassword: 'oldpassword',
        newPassword: 'newpassword',
      }).success,
    ).toBe(true);
  });
});
