import type { UserSummary } from '@starter/shared';

export type CreateUserProfileRecord = {
  id: string;
  email: string;
  role: 'member' | 'admin';
  teacher: boolean;
};

export type UpdateUserProfileRecord = {
  email?: string;
  role?: 'member' | 'admin';
  teacher?: boolean;
  passwordReset?: boolean;
};

/** Cổng lưu trữ hồ sơ người dùng, quyền giáo viên và nhật ký quản trị tài khoản. */
export interface UserRepository {
  list(): Promise<UserSummary[]>;
  findById(userId: string): Promise<UserSummary | null>;
  findByEmail(email: string): Promise<UserSummary | null>;
  createWithRoles(actorId: string, input: CreateUserProfileRecord): Promise<UserSummary>;
  updateWithRoles(
    actorId: string,
    userId: string,
    input: UpdateUserProfileRecord,
    onBeforeCommit?: () => Promise<void>,
  ): Promise<UserSummary | null>;
  deleteWithAudit(
    actorId: string,
    userId: string,
    onBeforeCommit?: () => Promise<void>,
  ): Promise<boolean>;
  recordPasswordChange(userId: string): Promise<void>;
}
