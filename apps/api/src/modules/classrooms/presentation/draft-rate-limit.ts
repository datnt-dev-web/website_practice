import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { AuthUser } from '../../../infrastructure/auth/middleware.js';

/** Số lần gọi API bản nháp tối đa mỗi người dùng trong một phút (autosave + polling của giáo viên). */
export const DRAFT_RATE_LIMIT_PER_MINUTE = 90;

// Đường dẫn tương đối so với /api/v1 (chuỗi `/classrooms/:id/...` khi limiter toàn cục mount ở /api/v1).
const DRAFT_PATH = /^\/classrooms\/[^/]+\/(?:problems\/[^/]+\/drafts\/[^/]+|problem-drafts)\/?$/;

/** Nhận diện các endpoint bản nháp để limiter theo IP toàn cục bỏ qua (cả lớp thường dùng chung một IP). */
export const isDraftRequest = (request: Pick<Request, 'method' | 'path'>): boolean =>
  (request.method === 'GET' || request.method === 'PUT') && DRAFT_PATH.test(request.path);

/** Limiter riêng theo user id đã xác thực; phải mount sau middleware auth. Mỗi router một store riêng. */
export const createDraftRateLimit = (): RequestHandler => rateLimit({
  windowMs: 60_000,
  limit: DRAFT_RATE_LIMIT_PER_MINUTE,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (_request, response) => (response.locals.user as AuthUser).id,
});
