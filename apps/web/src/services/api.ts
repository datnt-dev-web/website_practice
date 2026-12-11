import type { ApiFailure, ApiSuccess } from '@starter/shared';
import { getSupabaseBrowser } from '../lib/supabase/browser';

const errorMessages: Record<string, string> = {
  'Resource not found': 'Không tìm thấy dữ liệu yêu cầu.',
  'Invalid request': 'Thông tin gửi đi chưa hợp lệ.',
  'Malformed JSON': 'Dữ liệu gửi đi chưa đúng định dạng.',
  'Resource already exists': 'Dữ liệu này đã tồn tại.',
  'Database is unavailable': 'Cơ sở dữ liệu tạm thời không khả dụng.',
  'Internal server error': 'Máy chủ gặp sự cố. Vui lòng thử lại sau.',
  'User not found': 'Không tìm thấy tài khoản.',
  'Username already exists': 'Tên đăng nhập này đã tồn tại.',
  'Cannot remove your own admin role': 'Không thể tự gỡ quyền quản trị viên của chính bạn.',
  'Cannot delete your own account': 'Không thể tự xóa tài khoản đang đăng nhập.',
  'User has owned resources or audit history and cannot be deleted': 'Tài khoản này đang sở hữu lớp học, bài tập hoặc dữ liệu lịch sử nên không thể xóa.',
  'Current password is incorrect': 'Mật khẩu hiện tại chưa chính xác.',
  'Auth administration is not configured': 'Máy chủ chưa cấu hình khóa quản trị tài khoản (SUPABASE_SECRET_KEY).',
  'Could not create auth account': 'Không thể tạo tài khoản xác thực. Vui lòng thử lại.',
  'Could not update auth account': 'Không thể cập nhật tài khoản xác thực. Vui lòng thử lại.',
  'Could not delete auth account': 'Không thể xóa tài khoản xác thực. Vui lòng thử lại.',
  'Item not found': 'Không tìm thấy mục mẫu.',
  'Classroom not found': 'Không tìm thấy lớp học.',
  'Archived classroom cannot be edited': 'Không thể sửa lớp đã lưu trữ.',
  'Classroom is archived': 'Lớp học đã được lưu trữ.',
  'Join code not found': 'Không tìm thấy mã tham gia.',
  'You already own this classroom': 'Bạn đang là giáo viên của lớp này.',
  'You cannot rejoin this classroom': 'Bạn không thể tham gia lại lớp này.',
  'Owner is not a class member': 'Giáo viên không nằm trong danh sách học sinh.',
  'Member not found': 'Không tìm thấy học sinh.',
  'Member status has changed': 'Trạng thái học sinh đã thay đổi. Vui lòng tải lại.',
  'Account has not been provisioned': 'Tài khoản chưa được quản trị viên cấp quyền truy cập.',
  'Invalid or expired session': 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.',
  'Authentication service is unavailable': 'Không thể kết nối đến dịch vụ xác thực. Vui lòng thử lại sau.',
  'Problem not found': 'Không tìm thấy bài tập hoặc bạn chưa có quyền xem.',
  'Problem was changed in another tab': 'Bài tập đã được chỉnh sửa ở nơi khác. Tải lại trước khi lưu tiếp.',
  'Classroom is not owned by this teacher': 'Bạn không có quyền giao bài vào lớp này.',
  'Publish requires content, reference code, sample and hidden tests': 'Cần nội dung, đáp án mẫu, ít nhất một test công khai và một test ẩn trước khi xuất bản.',
  'Solution file not found': 'Không tìm thấy tài liệu đáp án.',
  'Solution file is not owned by this user': 'Bạn không có quyền sử dụng tệp đáp án này.',
  'Storage is not configured': 'Hệ thống lưu trữ tệp chưa được cấu hình.',
  'Could not initialize storage bucket': 'Không khởi tạo được kho lưu trữ tệp.',
  'Could not create upload URL': 'Không tạo được liên kết tải tệp lên.',
  'Algorithm not found': 'Không tìm thấy mô phỏng thuật toán.',
  'Classroom file not found': 'Không tìm thấy tài liệu lớp học.',
  'Topic not found': 'Không tìm thấy chủ đề trong lớp học.',
  'Topic already exists in this classroom': 'Tên chủ đề này đã tồn tại trong lớp học.',
  'Live session is not active': 'Phiên code trực tiếp hiện chưa được giáo viên mở.',
  'Practice set not found': 'Không tìm thấy đề luyện tập.',
  'Practice set is closed': 'Đề luyện tập này đã đóng.',
  'Practice set deadline has passed': 'Đã quá hạn nộp của đề luyện tập này.',
  'Maximum attempts reached': 'Bạn đã dùng hết số lần làm bài cho phép.',
  'Practice submission not found': 'Không tìm thấy bài nộp luyện tập.',
  'Question not found': 'Không tìm thấy câu hỏi trong đề luyện tập.',
  'Problem has no test cases configured': 'Bài tập chưa được cấu hình test case để chấm.',
  'Practice set problems must be published in this classroom': 'Các bài trong đề luyện tập phải đã xuất bản và thuộc lớp này.',
};

const fallbackMessages: Record<string, string> = {
  UNAUTHORIZED: 'Vui lòng đăng nhập để tiếp tục.',
  FORBIDDEN: 'Bạn không có quyền thực hiện thao tác này.',
  NOT_FOUND: 'Không tìm thấy dữ liệu yêu cầu.',
  CONFLICT: 'Dữ liệu đã thay đổi hoặc bị trùng. Vui lòng kiểm tra lại.',
  VALIDATION_ERROR: 'Thông tin gửi đi chưa hợp lệ.',
  DATABASE_UNAVAILABLE: 'Cơ sở dữ liệu tạm thời không khả dụng.',
};

/** Giữ thông báo từ API dễ hiểu bằng tiếng Việt mà không đổi hợp đồng phản hồi của backend. */
function apiErrorMessage(code: string, message: string): string {
  return errorMessages[message] ?? fallbackMessages[code] ?? 'Không thể hoàn tất thao tác. Vui lòng thử lại.';
}

export class ApiRequestError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) { super(message); }
}

async function fetchWithAuth(path: string, init: RequestInit = {}, contentType?: string): Promise<Response> {
  const { data: { session } } = await getSupabaseBrowser().auth.getSession();
  if (!session) throw new ApiRequestError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục.');
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) throw new ApiRequestError(503, 'CONFIGURATION_ERROR', 'Chưa cấu hình địa chỉ API.');
  const headers = new Headers(init.headers);
  if (contentType) headers.set('content-type', contentType);
  headers.set('authorization', `Bearer ${session.access_token}`);
  try {
    return await fetch(`${base}${path}`, { ...init, headers, cache: 'no-store' });
  } catch {
    throw new ApiRequestError(0, 'NETWORK_ERROR', 'Không thể kết nối đến máy chủ. Vui lòng thử lại.');
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<ApiSuccess<T>> {
  const response = await fetchWithAuth(path, init, 'application/json');
  if (response.status === 204) return { success: true, data: undefined as T };
  let body: ApiSuccess<T> | ApiFailure;
  try {
    body = await response.json() as ApiSuccess<T> | ApiFailure;
  } catch {
    throw new ApiRequestError(response.status, 'INVALID_RESPONSE', 'Máy chủ trả về dữ liệu không hợp lệ.');
  }
  if (!response.ok || !body.success) throw new ApiRequestError(response.status, body.success ? 'HTTP_ERROR' : body.error.code, body.success ? 'Yêu cầu không thành công.' : apiErrorMessage(body.error.code, body.error.message));
  return body;
}

/** Tải dữ liệu nhị phân (PDF/Word) từ API có xác thực Bearer token. */
export async function apiRequestBlob(path: string): Promise<Blob> {
  const response = await fetchWithAuth(path);
  if (!response.ok) {
    let body: ApiFailure | undefined;
    try { body = await response.json() as ApiFailure; } catch { /* Bỏ qua nếu phản hồi lỗi không phải JSON. */ }
    const message = body && !body.success ? apiErrorMessage(body.error.code, body.error.message) : 'Không tải được tài liệu.';
    throw new ApiRequestError(response.status, body && !body.success ? body.error.code : 'HTTP_ERROR', message);
  }
  return response.blob();
}
