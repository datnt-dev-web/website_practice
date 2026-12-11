import { describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';
import type { UserSummary } from '@starter/shared';
import { createApp } from '../src/app/app.js';
import type { AuthUser } from '../src/infrastructure/auth/middleware.js';
import { UserManagementService } from '../src/modules/users/application/user-management-service.js';
import type { AuthAdminGateway } from '../src/modules/users/domain/auth-admin-gateway.js';
import type { UserRepository } from '../src/modules/users/domain/user-repository.js';

const adminActor: AuthUser = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'admin@users.example.com',
  role: 'admin',
  roles: ['admin'],
};

const studentActor: AuthUser = {
  id: '00000000-0000-4000-8000-000000000002',
  email: 'hs01@users.example.com',
  role: 'member',
  roles: ['student'],
};

const studentSummary: UserSummary = {
  id: studentActor.id,
  email: studentActor.email,
  role: 'member',
  roles: ['student'],
};

function createDeps(overrides: {
  repository?: Partial<UserRepository>;
  authGateway?: Partial<AuthAdminGateway>;
} = {}) {
  const repository: UserRepository = {
    list: vi.fn(async () => [studentSummary]),
    findById: vi.fn(async (id) => (id === studentSummary.id ? studentSummary : null)),
    findByEmail: vi.fn(async (email) => (email === studentSummary.email ? studentSummary : null)),
    createWithRoles: vi.fn(async (_actorId, input) => ({
      id: input.id,
      email: input.email,
      role: input.role,
      roles: [
        ...(input.role === 'admin' ? (['admin'] as const) : (['student'] as const)),
        ...(input.teacher ? (['teacher'] as const) : []),
      ],
    })),
    updateWithRoles: vi.fn(async (_actorId, id, input, onBeforeCommit) => {
      if (onBeforeCommit) await onBeforeCommit();
      return {
        id,
        email: input.email ?? studentSummary.email,
        role: input.role ?? studentSummary.role,
        roles: [
          ...((input.role ?? studentSummary.role) === 'admin'
            ? (['admin'] as const)
            : (['student'] as const)),
          ...(input.teacher ? (['teacher'] as const) : []),
        ],
      };
    }),
    deleteWithAudit: vi.fn(async (_actorId, _id, onBeforeCommit) => {
      if (onBeforeCommit) await onBeforeCommit();
      return true;
    }),
    recordPasswordChange: vi.fn(async () => undefined),
    ...overrides.repository,
  };

  const authGateway: AuthAdminGateway = {
    createUser: vi.fn(async () => ({ id: '00000000-0000-4000-8000-000000000099' })),
    updateUser: vi.fn(async () => undefined),
    deleteUser: vi.fn(async () => undefined),
    verifyPassword: vi.fn(async () => true),
    ...overrides.authGateway,
  };

  return {
    repository,
    authGateway,
    service: new UserManagementService(repository, authGateway),
  };
}

describe('quản trị tài khoản nội bộ và đổi mật khẩu', () => {
  it('hoàn tác tài khoản Auth nếu lưu hồ sơ PostgreSQL thất bại', async () => {
    const { service, authGateway } = createDeps({
      repository: {
        findByEmail: vi.fn(async () => null),
        createWithRoles: vi.fn(async () => {
          throw new Error('DB write failed');
        }),
      },
    });

    await expect(
      service.create(adminActor.id, {
        username: 'hs02',
        password: 'password123',
        role: 'member',
        teacher: false,
      }),
    ).rejects.toThrow('DB write failed');
    expect(authGateway.deleteUser).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000099');
  });

  it('chặn trùng tên đăng nhập khi tạo tài khoản', async () => {
    const { service, authGateway } = createDeps();
    await expect(
      service.create(adminActor.id, {
        username: 'hs01',
        password: 'password123',
        role: 'member',
        teacher: false,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
    expect(authGateway.createUser).not.toHaveBeenCalled();
  });

  it('cho phép quản trị viên đặt lại mật khẩu học sinh và chặn tự hạ quyền hoặc tự xóa', async () => {
    const { service, repository, authGateway } = createDeps({
      repository: {
        findById: vi.fn(async (id) =>
          id === adminActor.id
            ? { id: adminActor.id, email: adminActor.email, role: 'admin', roles: ['admin'] }
            : id === studentActor.id
              ? studentSummary
              : null,
        ),
      },
    });

    const updated = await service.update(adminActor.id, studentActor.id, {
      password: 'resetpass123',
      teacher: true,
    });
    expect(updated.roles).toEqual(['student', 'teacher']);
    expect(authGateway.updateUser).toHaveBeenCalledWith(studentActor.id, {
      password: 'resetpass123',
    });
    expect(repository.updateWithRoles).toHaveBeenCalledWith(
      adminActor.id,
      studentActor.id,
      { teacher: true, passwordReset: true },
      expect.any(Function),
    );

    await expect(
      service.update(adminActor.id, adminActor.id, { role: 'member' }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(service.delete(adminActor.id, adminActor.id)).rejects.toMatchObject({
      status: 400,
    });
  });

  it('kiểm tra mật khẩu hiện tại khi học sinh tự đổi mật khẩu', async () => {
    const wrongDeps = createDeps({
      authGateway: { verifyPassword: vi.fn(async () => false) },
    });
    await expect(
      wrongDeps.service.changeOwnPassword(studentActor, {
        currentPassword: 'wrong',
        newPassword: 'newpassword123',
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(wrongDeps.authGateway.updateUser).not.toHaveBeenCalled();

    const okDeps = createDeps();
    await okDeps.service.changeOwnPassword(studentActor, {
      currentPassword: 'oldpassword123',
      newPassword: 'newpassword123',
    });
    expect(okDeps.authGateway.updateUser).toHaveBeenCalledWith(studentActor.id, {
      password: 'newpassword123',
    });
    expect(okDeps.repository.recordPasswordChange).toHaveBeenCalledWith(studentActor.id);
  });

  it('phân quyền route API: chỉ admin được CRUD tài khoản, học sinh được tự đổi mật khẩu', async () => {
    const { service } = createDeps({
      repository: { findByEmail: vi.fn(async () => null) },
    });
    const studentApp = createApp({
      auth: (_req, res, next) => {
        res.locals.user = studentActor;
        next();
      },
      users: service,
    });

    expect(
      (
        await supertest(studentApp)
          .post('/api/v1/users')
          .send({ username: 'hs03', password: 'password123' })
      ).status,
    ).toBe(403);
    expect(
      (
        await supertest(studentApp)
          .patch(`/api/v1/users/${studentActor.id}`)
          .send({ password: 'password123' })
      ).status,
    ).toBe(403);
    expect((await supertest(studentApp).delete(`/api/v1/users/${studentActor.id}`)).status).toBe(
      403,
    );

    const changed = await supertest(studentApp)
      .put('/api/v1/users/me/password')
      .send({ currentPassword: 'oldpassword123', newPassword: 'newpassword123' });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ success: true, data: { changed: true } });

    const adminApp = createApp({
      auth: (_req, res, next) => {
        res.locals.user = adminActor;
        next();
      },
      users: service,
    });
    const created = await supertest(adminApp)
      .post('/api/v1/users')
      .send({ username: 'hs03', password: 'password123', role: 'member', teacher: false });
    expect(created.status).toBe(201);
    expect(created.body.data.email).toBe('hs03@users.example.com');

    const patched = await supertest(adminApp)
      .patch(`/api/v1/users/${studentActor.id}`)
      .send({ password: 'newpass123' });
    expect(patched.status).toBe(200);

    const deleted = await supertest(adminApp).delete(`/api/v1/users/${studentActor.id}`);
    expect(deleted.status).toBe(204);
  });
});
