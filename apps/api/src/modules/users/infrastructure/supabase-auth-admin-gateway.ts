import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ERROR_CODES } from '@starter/shared';
import { AppError } from '../../../common/errors/app-error.js';
import { env } from '../../../config/env.js';
import type { AuthAdminGateway } from '../domain/auth-admin-gateway.js';

function isDuplicateAuthError(error: {
  status?: number | undefined;
  code?: string | undefined;
  message: string;
}): boolean {
  return (
    error.code === 'email_exists' ||
    error.status === 422 ||
    /already|exists|registered/i.test(error.message)
  );
}

/** Cài đặt cổng quản trị tài khoản thông qua Supabase Auth Admin API và Auth public client. */
export class SupabaseAuthAdminGateway implements AuthAdminGateway {
  private adminClient(): SupabaseClient {
    if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
      throw new AppError(503, ERROR_CODES.AUTH_UNAVAILABLE, 'Auth administration is not configured');
    }
    return createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  private publicClient(): SupabaseClient {
    if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) {
      throw new AppError(503, ERROR_CODES.AUTH_UNAVAILABLE, 'Authentication service is unavailable');
    }
    return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async createUser(email: string, password: string): Promise<{ id: string }> {
    const { data, error } = await this.adminClient().auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error) {
      if (isDuplicateAuthError(error)) {
        throw new AppError(409, ERROR_CODES.CONFLICT, 'Username already exists');
      }
      throw new AppError(502, ERROR_CODES.AUTH_UNAVAILABLE, 'Could not create auth account');
    }
    if (!data.user) {
      throw new AppError(502, ERROR_CODES.AUTH_UNAVAILABLE, 'Could not create auth account');
    }
    return { id: data.user.id };
  }

  async updateUser(userId: string, input: { email?: string; password?: string }): Promise<void> {
    const attributes: { email?: string; email_confirm?: boolean; password?: string } = {};
    if (input.email !== undefined) {
      attributes.email = input.email;
      attributes.email_confirm = true;
    }
    if (input.password !== undefined) {
      attributes.password = input.password;
    }
    const { error } = await this.adminClient().auth.admin.updateUserById(userId, attributes);
    if (!error) return;
    if (isDuplicateAuthError(error)) {
      throw new AppError(409, ERROR_CODES.CONFLICT, 'Username already exists');
    }
    if (error.status === 404 || /not found/i.test(error.message)) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'User not found');
    }
    throw new AppError(502, ERROR_CODES.AUTH_UNAVAILABLE, 'Could not update auth account');
  }

  async deleteUser(userId: string): Promise<void> {
    const { error } = await this.adminClient().auth.admin.deleteUser(userId);
    if (!error) return;
    if (error.status === 404 || /not found/i.test(error.message)) return;
    throw new AppError(502, ERROR_CODES.AUTH_UNAVAILABLE, 'Could not delete auth account');
  }

  async verifyPassword(email: string, password: string): Promise<boolean> {
    const { data, error } = await this.publicClient().auth.signInWithPassword({ email, password });
    if (!error && data.user) return true;
    if (error && (error.code === 'invalid_credentials' || error.status === 400)) return false;
    throw new AppError(503, ERROR_CODES.AUTH_UNAVAILABLE, 'Authentication service is unavailable');
  }
}
