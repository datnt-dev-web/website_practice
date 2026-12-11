import { Router } from 'express';
import {
  changePasswordInputSchema,
  createUserInputSchema,
  updateUserInputSchema,
} from '@starter/shared';
import { z } from 'zod';
import type { Sequelize } from 'sequelize';
import { validateBody } from '../../../common/middleware/validate.js';
import { requireRole, type AuthUser } from '../../../infrastructure/auth/middleware.js';
import { computeLearningProgress, GetLearningProgress } from '../application/get-learning-progress.js';
import { ListUsers } from '../application/list-users.js';
import { SetTeacherRole } from '../application/set-teacher-role.js';
import { UserManagementService } from '../application/user-management-service.js';
import { SequelizeLearningProgressRepository } from '../infrastructure/sequelize-learning-progress-repository.js';
import { SequelizeRoleRepository } from '../infrastructure/sequelize-role-repository.js';
import { SequelizeUserRepository } from '../infrastructure/sequelize-user-repository.js';
import { SupabaseAuthAdminGateway } from '../infrastructure/supabase-auth-admin-gateway.js';

export function userRoutes(database?: Sequelize, userManagement?: UserManagementService): Router {
  const router = Router();
  const userRepository = new SequelizeUserRepository(database);
  const listUsers = new ListUsers(userRepository);
  const learningProgress = new GetLearningProgress(new SequelizeLearningProgressRepository());
  const management =
    userManagement ?? new UserManagementService(userRepository, new SupabaseAuthAdminGateway());

  router.get('/', requireRole('admin'), async (_request, response) => {
    response.json({ success: true, data: await listUsers.execute() });
  });

  router.post('/', requireRole('admin'), validateBody(createUserInputSchema), async (request, response) => {
    const actor = response.locals.user as AuthUser;
    const created = await management.create(actor.id, request.body);
    response.status(201).json({ success: true, data: created });
  });

  router.put('/me/password', validateBody(changePasswordInputSchema), async (request, response) => {
    const user = response.locals.user as AuthUser;
    await management.changeOwnPassword({ id: user.id, email: user.email }, request.body);
    response.json({ success: true, data: { changed: true } });
  });

  router.get('/me/learning-progress', async (_request, response) => {
    if (!database) {
      response.json({
        success: true,
        data: computeLearningProgress({ problemSubmissions: [], practiceSubmissions: [] }),
      });
      return;
    }
    response.json({
      success: true,
      data: await learningProgress.execute((response.locals.user as AuthUser).id),
    });
  });

  router.patch('/:id', requireRole('admin'), validateBody(updateUserInputSchema), async (request, response) => {
    const actor = response.locals.user as AuthUser;
    const updated = await management.update(actor.id, z.uuid().parse(request.params.id), request.body);
    response.json({ success: true, data: updated });
  });

  router.delete('/:id', requireRole('admin'), async (request, response) => {
    const actor = response.locals.user as AuthUser;
    await management.delete(actor.id, z.uuid().parse(request.params.id));
    response.status(204).send();
  });

  if (database) {
    const setTeacher = new SetTeacherRole(new SequelizeRoleRepository(database));
    router.put(
      '/:id/teacher-role',
      requireRole('admin'),
      validateBody(z.object({ enabled: z.boolean() })),
      async (request, response) => {
        await setTeacher.execute(
          (response.locals.user as AuthUser).id,
          z.uuid().parse(request.params.id),
          request.body.enabled,
        );
        response.json({ success: true, data: { enabled: request.body.enabled } });
      },
    );
  }
  return router;
}
