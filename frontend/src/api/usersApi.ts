import type {
  CreateUserPayload,
  PaginatedResponse,
  UpdateUserPayload,
  UserItem,
  UsersQueryParams,
} from '../types';
import { httpClient } from './httpClient';

export const usersApi = {
  async listUsers(params: UsersQueryParams = {}): Promise<PaginatedResponse<UserItem>> {
    const cleanParams: Record<string, string | number | boolean> = {};
    if (params.page !== undefined) {
      cleanParams.page = params.page;
    }
    if (params.limit !== undefined) {
      cleanParams.limit = params.limit;
    }
    if (params.branchId) {
      cleanParams.branchId = params.branchId;
    }
    if (params.role) {
      cleanParams.role = params.role;
    }
    if (params.isActive !== undefined) {
      cleanParams.isActive = params.isActive;
    }

    const { data } = await httpClient.get<PaginatedResponse<UserItem>>('/users', {
      params: cleanParams,
    });
    return data;
  },

  async createUser(payload: CreateUserPayload): Promise<UserItem> {
    const { data } = await httpClient.post<UserItem>('/users', payload);
    return data;
  },

  async updateUser(id: string, payload: UpdateUserPayload): Promise<UserItem> {
    const { data } = await httpClient.patch<UserItem>(`/users/${id}`, payload);
    return data;
  },
};
