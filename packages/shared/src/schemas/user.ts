import { z } from 'zod';

/** Quy tắc tên đăng nhập nội bộ, chỉ gồm chữ thường, số và các ký tự ., _, -. */
export const usernameSchema = z
  .string({ error: 'Vui lòng nhập tên đăng nhập' })
  .trim()
  .toLowerCase()
  .min(2, 'Tên đăng nhập cần ít nhất 2 ký tự')
  .max(64, 'Tên đăng nhập tối đa 64 ký tự')
  .regex(/^[a-z0-9._-]+$/, 'Tên đăng nhập chỉ gồm chữ cái không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang');

/** Quy tắc mật khẩu tối thiểu 6 ký tự tương thích với Supabase Auth. */
export const passwordSchema = z
  .string({ error: 'Vui lòng nhập mật khẩu' })
  .min(6, 'Mật khẩu cần ít nhất 6 ký tự')
  .max(128, 'Mật khẩu tối đa 128 ký tự');

export const userSummarySchema = z.object({
  id: z.uuid(),
  email: z.email(),
  role: z.enum(['member', 'admin']),
  roles: z.array(z.enum(['student', 'teacher', 'admin'])),
});

/** Dữ liệu đầu vào khi quản trị viên tạo tài khoản nội bộ mới. */
export const createUserInputSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  role: z.enum(['member', 'admin']).default('member'),
  teacher: z.boolean().default(false),
});

/** Dữ liệu đầu vào khi quản trị viên cập nhật tài khoản hoặc đặt lại mật khẩu. */
export const updateUserInputSchema = z
  .object({
    username: usernameSchema.optional(),
    role: z.enum(['member', 'admin']).optional(),
    teacher: z.boolean().optional(),
    password: passwordSchema.optional(),
  })
  .refine(
    (value) =>
      value.username !== undefined ||
      value.role !== undefined ||
      value.teacher !== undefined ||
      value.password !== undefined,
    { message: 'Cần ít nhất một thông tin để cập nhật' },
  );

/** Dữ liệu đầu vào khi người dùng tự đổi mật khẩu hiện tại. */
export const changePasswordInputSchema = z
  .object({
    currentPassword: z
      .string({ error: 'Vui lòng nhập mật khẩu hiện tại' })
      .min(1, 'Vui lòng nhập mật khẩu hiện tại')
      .max(128, 'Mật khẩu tối đa 128 ký tự'),
    newPassword: passwordSchema,
  })
  .refine((value) => value.currentPassword !== value.newPassword, {
    message: 'Mật khẩu mới phải khác mật khẩu hiện tại',
    path: ['newPassword'],
  });

export type UserSummary = z.infer<typeof userSummarySchema>;
export type CreateUserInput = z.infer<typeof createUserInputSchema>;
export type UpdateUserInput = z.infer<typeof updateUserInputSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordInputSchema>;

export type LearningBadge = {
  id: string;
  title: string;
  description: string;
  earned: boolean;
  progressLabel: string;
  category: 'streak' | 'problems' | 'practice' | 'topic';
};

export type LearningProgressSummary = {
  streakDays: number;
  bestStreakDays: number;
  activeDaysLast14: Array<{ date: string; count: number }>;
  problemsPassed: number;
  problemsAttempted: number;
  practiceSubmitted: number;
  totalSubmissions: number;
  earnedBadgeCount: number;
  badges: LearningBadge[];
};
