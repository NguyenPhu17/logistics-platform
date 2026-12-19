import axios from 'axios';
import type { ApiErrorResponse } from '../types';

export function getApiErrorStatus(error: unknown): number | null {
  if (axios.isAxiosError(error)) {
    return error.response?.status ?? null;
  }
  return null;
}

export function getApiErrorMessage(
  error: unknown,
  fallback = 'Đã xảy ra lỗi. Vui lòng thử lại.',
): string {
  if (axios.isAxiosError<Partial<ApiErrorResponse>>(error)) {
    const data = error.response?.data;
    if (data) {
      if (Array.isArray(data.message)) {
        const messages = data.message
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean);
        if (messages.length > 0) {
          return messages.join(' · ');
        }
      } else if (typeof data.message === 'string' && data.message.trim().length > 0) {
        return data.message.trim();
      }
      if (typeof data.error === 'string' && data.error.trim().length > 0) {
        return data.error.trim();
      }
    }

    if (!error.response && error.message) {
      return 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra backend đang chạy.';
    }
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim();
  }

  return fallback;
}
