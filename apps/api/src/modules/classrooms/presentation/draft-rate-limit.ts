import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { AuthUser } from '../../../infrastructure/auth/middleware.js';

/** Số lần gọi API bản nháp tối đa mỗi người dùng trong một phút (autosave). */
export const DRAFT_RATE_LIMIT_PER_MINUTE = 90;

/**
 * Hạn mức theo IP cho API bản nháp, nới hơn limiter toàn cục vì cả lớp thường dùng chung một IP,
 * nhưng vẫn chặn yêu cầu chưa xác thực dồn dập trước khi tới bước kiểm tra token với Supabase.
 */
export const DRAFT_IP_RATE_LIMIT_PER_MINUTE = 600;

// Đường dẫn tương đối so với /api/v1 (chuỗi `/classrooms/:id/...` khi limiter toàn cục mount ở /api/v1).
const DRAFT_PATH = /^\/classrooms\/[^/]+\/problems\/[^/]+\/drafts\/[^/]+\/?$/;

/** Nhận diện các endpoint bản nháp để limiter theo IP toàn cục bỏ qua và dùng limiter IP riêng. */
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

/**
 * Limiter theo IP chỉ cho endpoint bản nháp; mount cạnh limiter toàn cục (trước auth). Dùng store riêng để
 * lượt autosave của cả lớp không ăn vào hạn mức chung của các API khác trên cùng IP.
 */
export const createDraftIpRateLimit = (): RequestHandler => rateLimit({
  windowMs: 60_000,
  limit: DRAFT_IP_RATE_LIMIT_PER_MINUTE,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: (request) => !isDraftRequest(request),
});
