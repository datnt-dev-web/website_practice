import express, { type RequestHandler } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import type { Sequelize } from 'sequelize';
import { z } from 'zod';
import { corsOrigins, env } from '../config/env.js';
import { AppError } from '../common/errors/app-error.js';
import { requestContext } from '../common/middleware/request-context.js';
import { errorHandler, notFound } from '../common/middleware/error-handler.js';
import { requireAuth, type AuthUser } from '../infrastructure/auth/middleware.js';
import { createUploadUrl } from '../infrastructure/storage/storage.js';
import { DemoItemService } from '../modules/demo-items/application/demo-item-service.js';
import { SequelizeDemoItemRepository } from '../modules/demo-items/infrastructure/sequelize-demo-item-repository.js';
import { demoItemRoutes } from '../modules/demo-items/presentation/routes.js';
import { userRoutes } from '../modules/users/presentation/routes.js';
import type { UserManagementService } from '../modules/users/application/user-management-service.js';
import { ClassroomService } from '../modules/classrooms/application/classroom-service.js';
import { SequelizeClassroomRepository } from '../modules/classrooms/infrastructure/sequelize-classroom-repository.js';
import { classroomRoutes } from '../modules/classrooms/presentation/routes.js';
import { ProblemService } from '../modules/problems/application/problem-service.js';
import { SequelizeProblemRepository } from '../modules/problems/infrastructure/sequelize-problem-repository.js';
import { problemRoutes } from '../modules/problems/presentation/routes.js';
import { AlgorithmService } from '../modules/algorithms/application/algorithm-service.js';
import { SequelizeAlgorithmRepository } from '../modules/algorithms/infrastructure/sequelize-algorithm-repository.js';
import { algorithmRoutes } from '../modules/algorithms/presentation/routes.js';
import { createDraftIpRateLimit, isDraftRequest } from '../modules/classrooms/presentation/draft-rate-limit.js';
import { openApiDocument } from '../routes/openapi.js';

export function createApp(options: { database?: Sequelize; auth?: RequestHandler; items?: DemoItemService; users?: UserManagementService; classrooms?: ClassroomService; problems?: ProblemService; algorithms?: AlgorithmService } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY === 'true') app.set('trust proxy', 1);
  app.use(requestContext, helmet(), cors({ origin: corsOrigins }));
  app.use('/api/v1/algorithms', express.json({ limit: '3mb' }));
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/v1', rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false, skip: isDraftRequest }));
  app.use('/api/v1', createDraftIpRateLimit());
  app.get('/api/v1/health', (_request, response) => response.json({ success: true, data: { status: 'ok' } }));
  app.get('/api/v1/ready', async (_request, response) => {
    if (!options.database) throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database is not configured');
    try { await options.database.authenticate(); }
    catch { throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database is unavailable'); }
    response.json({ success: true, data: { status: 'ready' } });
  });
  app.get('/api/v1/openapi.json', (_request, response) => response.json(openApiDocument));
  app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument));
  const auth = options.auth ?? requireAuth(options.database);
  app.get('/api/v1/auth/me', auth, (_request, response) => response.json({ success: true, data: response.locals.user }));
  app.post('/api/v1/storage/upload-url', auth, async (request, response) => {
    const { fileName } = z.object({ fileName: z.string().min(1).max(120) }).parse(request.body);
    const data = await createUploadUrl((response.locals.user as AuthUser).id, fileName);
    response.status(201).json({ success: true, data });
  });
  const items = options.items ?? new DemoItemService(new SequelizeDemoItemRepository());
  app.use('/api/v1/demo-items', auth, demoItemRoutes(items));
  app.use('/api/v1/users', auth, userRoutes(options.database, options.users));
  const classrooms = options.classrooms ?? new ClassroomService(new SequelizeClassroomRepository());
  app.use('/api/v1/classrooms', auth, classroomRoutes(classrooms));
  app.use('/api/v1/problems', auth, problemRoutes(options.problems ?? new ProblemService(new SequelizeProblemRepository())));
  app.use('/api/v1/algorithms', auth, algorithmRoutes(options.algorithms ?? new AlgorithmService(new SequelizeAlgorithmRepository())));
  app.use(notFound, errorHandler);
  return app;
}
