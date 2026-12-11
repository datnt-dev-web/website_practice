/** Cổng giao tiếp với dịch vụ xác thực để tạo, cập nhật, xóa tài khoản và xác minh mật khẩu. */
export interface AuthAdminGateway {
  createUser(email: string, password: string): Promise<{ id: string }>;
  updateUser(userId: string, input: { email?: string; password?: string }): Promise<void>;
  deleteUser(userId: string): Promise<void>;
  verifyPassword(email: string, password: string): Promise<boolean>;
}
