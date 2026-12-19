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
