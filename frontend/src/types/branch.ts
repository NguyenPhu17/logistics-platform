export interface BranchItem {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface QueryBranchesParams {
  page?: number;
  limit?: number;
  search?: string;
  isActive?: boolean;
}

export interface CreateBranchPayload {
  code: string;
  name: string;
  address: string;
  phone?: string | null;
  isActive?: boolean;
}

export interface UpdateBranchPayload {
  code?: string;
  name?: string;
  address?: string;
  phone?: string | null;
  isActive?: boolean;
}
