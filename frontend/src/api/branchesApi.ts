import type {
  BranchItem,
  CreateBranchPayload,
  PaginatedResponse,
  QueryBranchesParams,
  UpdateBranchPayload,
} from '../types';
import { httpClient } from './httpClient';

export const branchesApi = {
  async listBranches(params: QueryBranchesParams = {}): Promise<PaginatedResponse<BranchItem>> {
    const cleanParams: Record<string, string | number | boolean> = {};
    if (params.page !== undefined) {
      cleanParams.page = params.page;
    }
    if (params.limit !== undefined) {
      cleanParams.limit = params.limit;
    }
    const search = params.search?.trim();
    if (search) {
      cleanParams.search = search;
    }
    if (params.isActive !== undefined) {
      cleanParams.isActive = params.isActive;
    }

    const { data } = await httpClient.get<PaginatedResponse<BranchItem>>('/branches', {
      params: cleanParams,
    });
    return data;
  },

  async getBranch(id: string): Promise<BranchItem> {
    const { data } = await httpClient.get<BranchItem>(`/branches/${id}`);
    return data;
  },

  async createBranch(payload: CreateBranchPayload): Promise<BranchItem> {
    const { data } = await httpClient.post<BranchItem>('/branches', payload);
    return data;
  },

  async updateBranch(id: string, payload: UpdateBranchPayload): Promise<BranchItem> {
    const { data } = await httpClient.patch<BranchItem>(`/branches/${id}`, payload);
    return data;
  },
};
