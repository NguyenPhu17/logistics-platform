export type UserRole = 'ADMIN' | 'WAREHOUSE_MANAGER' | 'DISPATCHER';

export interface BranchSummary {
  id: string;
  code: string;
  name: string;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  branchId: string | null;
  branch: BranchSummary | null;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface RefreshTokenResponse {
  accessToken: string;
  refreshToken?: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface LoginResponse extends AuthTokens {
  user: AuthUser;
}

export interface UserItem {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  branchId: string | null;
  branch: BranchSummary | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UsersQueryParams {
  page?: number;
  limit?: number;
  branchId?: string;
  role?: UserRole;
  isActive?: boolean;
}

export interface CreateUserPayload {
  email: string;
  password: string;
  fullName: string;
  role: UserRole;
  branchId?: string | null;
  isActive?: boolean;
}

export interface UpdateUserPayload {
  fullName?: string;
  role?: UserRole;
  branchId?: string | null;
  isActive?: boolean;
  password?: string;
}
