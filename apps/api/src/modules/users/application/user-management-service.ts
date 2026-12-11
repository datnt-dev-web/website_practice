import {
  ERROR_CODES,
  loginEmail,
  type ChangePasswordInput,
  type CreateUserInput,
  type UpdateUserInput,
  type UserSummary,
} from '@starter/shared';
import { AppError } from '../../../common/errors/app-error.js';
import type { AuthAdminGateway } from '../domain/auth-admin-gateway.js';
import type { UserRepository } from '../domain/user-repository.js';

/** Điều phối nghiệp vụ tạo, sửa, xóa tài khoản nội bộ và tự đổi mật khẩu. */
export class UserManagementService {
  constructor(
    private readonly repository: UserRepository,
    private readonly authGateway: AuthAdminGateway,
  ) {}

  async create(actorId: string, input: CreateUserInput): Promise<UserSummary> {
    const email = loginEmail(input.username);
    const existing = await this.repository.findByEmail(email);
    if (existing) {
      throw new AppError(409, ERROR_CODES.CONFLICT, 'Username already exists');
    }
    const createdAuth = await this.authGateway.createUser(email, input.password);
    try {
      return await this.repository.createWithRoles(actorId, {
        id: createdAuth.id,
        email,
        role: input.role,
        teacher: input.teacher,
      });
    } catch (error) {
      // Hoàn tác tài khoản Auth vừa tạo nếu không lưu được hồ sơ vào PostgreSQL.
      await this.authGateway.deleteUser(createdAuth.id).catch(() => undefined);
      throw error;
    }
  }

  async update(actorId: string, userId: string, input: UpdateUserInput): Promise<UserSummary> {
    const existing = await this.repository.findById(userId);
    if (!existing) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'User not found');
    }
    if (actorId === userId && input.role === 'member' && existing.role === 'admin') {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Cannot remove your own admin role');
    }

    const nextEmail = input.username !== undefined ? loginEmail(input.username) : undefined;
    if (nextEmail && nextEmail !== existing.email) {
      const duplicate = await this.repository.findByEmail(nextEmail);
      if (duplicate && duplicate.id !== userId) {
        throw new AppError(409, ERROR_CODES.CONFLICT, 'Username already exists');
      }
    }

    const authPatch: { email?: string; password?: string } = {};
    if (nextEmail && nextEmail !== existing.email) authPatch.email = nextEmail;
    if (input.password !== undefined) authPatch.password = input.password;

    const updated = await this.repository.updateWithRoles(
      actorId,
      userId,
      {
        ...(nextEmail !== undefined ? { email: nextEmail } : {}),
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.teacher !== undefined ? { teacher: input.teacher } : {}),
        ...(input.password !== undefined ? { passwordReset: true } : {}),
      },
      Object.keys(authPatch).length > 0
        ? () => this.authGateway.updateUser(userId, authPatch)
        : undefined,
    );
    if (!updated) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'User not found');
    }
    return updated;
  }

  async delete(actorId: string, userId: string): Promise<void> {
    if (actorId === userId) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Cannot delete your own account');
    }
    const deleted = await this.repository.deleteWithAudit(actorId, userId, () =>
      this.authGateway.deleteUser(userId),
    );
    if (!deleted) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'User not found');
    }
  }

  async changeOwnPassword(
    user: { id: string; email: string },
    input: ChangePasswordInput,
  ): Promise<void> {
    const valid = await this.authGateway.verifyPassword(user.email, input.currentPassword);
    if (!valid) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Current password is incorrect');
    }
    await this.authGateway.updateUser(user.id, { password: input.newPassword });
    await this.repository.recordPasswordChange(user.id);
  }
}
