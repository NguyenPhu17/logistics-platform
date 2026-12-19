import { UserRole } from '@prisma/client';
import { Request } from 'express';

export type JwtTokenType = 'access' | 'refresh';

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

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  branchId: string | null;
  jti: string;
  sid: string;
  type: JwtTokenType;
  iat?: number;
  exp?: number;
}

export interface AuthTokenContext {
  token: string;
  jti: string;
  sid: string;
  exp: number;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface LoginResponse extends AuthTokens {
  user: AuthUser;
}

export interface AuthenticatedRequest extends Request {
  user: AuthUser;
  authToken: AuthTokenContext;
}

export type BranchScopeSource = 'params' | 'query' | 'body';

export interface BranchScopeOptions {
  source?: BranchScopeSource | BranchScopeSource[];
  field?: string;
  required?: boolean;
}
