import { ERROR_CODES, type UserSummary } from '@starter/shared';
import { ForeignKeyConstraintError, Op, type Sequelize } from 'sequelize';
import { AppError } from '../../../common/errors/app-error.js';
import { AuditLogModel } from '../../../database/models/audit-log.model.js';
import { ClassMemberModel } from '../../../database/models/class-member.model.js';
import { ProfileModel } from '../../../database/models/profile.model.js';
import { UserRoleModel } from '../../../database/models/user-role.model.js';
import type {
  CreateUserProfileRecord,
  UpdateUserProfileRecord,
  UserRepository,
} from '../domain/user-repository.js';

function buildUserSummary(
  id: string,
  email: string,
  role: 'member' | 'admin',
  isTeacher: boolean,
): UserSummary {
  return {
    id,
    email,
    role,
    roles: [
      ...(role === 'admin' ? ['admin' as const] : ['student' as const]),
      ...(isTeacher ? ['teacher' as const] : []),
    ],
  };
}

function isForeignKeyConstraint(error: unknown): boolean {
  if (error instanceof ForeignKeyConstraintError) return true;
  const details = error as { parent?: { code?: string }; original?: { code?: string } } | undefined;
  return details?.parent?.code === '23503' || details?.original?.code === '23503';
}

/** Triển khai UserRepository bằng Sequelize và giao dịch PostgreSQL. */
export class SequelizeUserRepository implements UserRepository {
  constructor(private readonly database?: Sequelize) {}

  private requireDatabase(): Sequelize {
    const db = this.database ?? ProfileModel.sequelize;
    if (!db) {
      throw new AppError(503, ERROR_CODES.DATABASE_UNAVAILABLE, 'Database is not configured');
    }
    return db;
  }

  async list(): Promise<UserSummary[]> {
    const profiles = await ProfileModel.findAll({ order: [['createdAt', 'DESC']], limit: 500 });
    if (profiles.length === 0) return [];
    const teacherRoles = await UserRoleModel.findAll({
      where: { userId: { [Op.in]: profiles.map((profile) => profile.id) }, role: 'teacher' },
    });
    const teachers = new Set(teacherRoles.map((role) => role.userId));
    return profiles.map(({ id, email, role }) => buildUserSummary(id, email, role, teachers.has(id)));
  }

  async findById(userId: string): Promise<UserSummary | null> {
    const profile = await ProfileModel.findByPk(userId);
    if (!profile) return null;
    const teacher = await UserRoleModel.count({ where: { userId: profile.id, role: 'teacher' } });
    return buildUserSummary(profile.id, profile.email, profile.role, teacher > 0);
  }

  async findByEmail(email: string): Promise<UserSummary | null> {
    const profile = await ProfileModel.findOne({ where: { email } });
    if (!profile) return null;
    const teacher = await UserRoleModel.count({ where: { userId: profile.id, role: 'teacher' } });
    return buildUserSummary(profile.id, profile.email, profile.role, teacher > 0);
  }

  async createWithRoles(actorId: string, input: CreateUserProfileRecord): Promise<UserSummary> {
    const database = this.requireDatabase();
    return database.transaction(async (transaction) => {
      const profile = await ProfileModel.create(
        { id: input.id, email: input.email, role: input.role },
        { transaction },
      );
      if (input.teacher) {
        await UserRoleModel.create({ userId: input.id, role: 'teacher' }, { transaction });
      }
      await AuditLogModel.create(
        {
          actorId,
          action: 'user.create',
          resourceType: 'profile',
          resourceId: input.id,
          beforeJson: null,
          afterJson: { email: input.email, role: input.role, teacher: input.teacher },
        },
        { transaction },
      );
      return buildUserSummary(profile.id, profile.email, profile.role, input.teacher);
    });
  }

  async updateWithRoles(
    actorId: string,
    userId: string,
    input: UpdateUserProfileRecord,
    onBeforeCommit?: () => Promise<void>,
  ): Promise<UserSummary | null> {
    const database = this.requireDatabase();
    return database.transaction(async (transaction) => {
      const profile = await ProfileModel.findByPk(userId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!profile) return null;

      if (input.email !== undefined && input.email !== profile.email) {
        const duplicate = await ProfileModel.findOne({
          where: { email: input.email, id: { [Op.ne]: userId } },
          transaction,
        });
        if (duplicate) {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'Username already exists');
        }
      }

      const existingTeacher = await UserRoleModel.findOne({
        where: { userId, role: 'teacher' },
        transaction,
      });
      const before = {
        email: profile.email,
        role: profile.role,
        teacher: Boolean(existingTeacher),
      };

      const nextEmail = input.email ?? profile.email;
      const nextRole = input.role ?? profile.role;
      if (nextEmail !== profile.email || nextRole !== profile.role) {
        await profile.update({ email: nextEmail, role: nextRole }, { transaction });
      }

      const nextTeacher = input.teacher !== undefined ? input.teacher : Boolean(existingTeacher);
      if (input.teacher === true && !existingTeacher) {
        await UserRoleModel.create({ userId, role: 'teacher' }, { transaction });
      }
      if (input.teacher === false && existingTeacher) {
        await existingTeacher.destroy({ transaction });
      }

      await AuditLogModel.create(
        {
          actorId,
          action: 'user.update',
          resourceType: 'profile',
          resourceId: userId,
          beforeJson: before,
          afterJson: {
            email: nextEmail,
            role: nextRole,
            teacher: nextTeacher,
            ...(input.passwordReset ? { passwordReset: true } : {}),
          },
        },
        { transaction },
      );

      // Đồng bộ Auth sau khi mọi kiểm tra và ghi DB trong transaction đã sẵn sàng.
      if (onBeforeCommit) await onBeforeCommit();
      return buildUserSummary(profile.id, nextEmail, nextRole, nextTeacher);
    });
  }

  async deleteWithAudit(
    actorId: string,
    userId: string,
    onBeforeCommit?: () => Promise<void>,
  ): Promise<boolean> {
    const database = this.requireDatabase();
    return database.transaction(async (transaction) => {
      const profile = await ProfileModel.findByPk(userId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!profile) return false;
      const before = { email: profile.email, role: profile.role };

      // Gỡ liên kết thành viên lớp học trước vì class_members dùng ON DELETE RESTRICT.
      await ClassMemberModel.destroy({ where: { userId }, transaction });
      try {
        await profile.destroy({ transaction });
      } catch (error) {
        if (isForeignKeyConstraint(error)) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            'User has owned resources or audit history and cannot be deleted',
          );
        }
        throw error;
      }

      await AuditLogModel.create(
        {
          actorId,
          action: 'user.delete',
          resourceType: 'profile',
          resourceId: userId,
          beforeJson: before,
          afterJson: null,
        },
        { transaction },
      );

      if (onBeforeCommit) await onBeforeCommit();
      return true;
    });
  }

  async recordPasswordChange(userId: string): Promise<void> {
    const database = this.requireDatabase();
    await database.transaction(async (transaction) => {
      await AuditLogModel.create(
        {
          actorId: userId,
          action: 'user.password.change',
          resourceType: 'profile',
          resourceId: userId,
          beforeJson: null,
          afterJson: { passwordChanged: true },
        },
        { transaction },
      );
    });
  }
}
