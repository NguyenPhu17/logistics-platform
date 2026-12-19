import type { AuthUser, LoginPayload, LoginResponse } from '../types';
import { httpClient } from './httpClient';

export const authApi = {
  async login(payload: LoginPayload): Promise<LoginResponse> {
    const { data } = await httpClient.post<LoginResponse>('/auth/login', payload);
    return data;
  },

  async logout(refreshToken?: string | null): Promise<{ message: string }> {
    const body = refreshToken ? { refreshToken } : {};
    const { data } = await httpClient.post<{ message: string }>('/auth/logout', body);
    return data;
  },

  async getMe(): Promise<AuthUser> {
    const { data } = await httpClient.get<AuthUser>('/auth/me');
    return data;
  },
};
