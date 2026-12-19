import type { UserRole } from '../types';

export const USER_ROLES: readonly UserRole[] = [
  'ADMIN',
  'WAREHOUSE_MANAGER',
  'DISPATCHER',
] as const;

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Quản trị viên',
  WAREHOUSE_MANAGER: 'Quản lý kho',
  DISPATCHER: 'Điều phối viên',
};

export const ROLE_BADGE_CLASSES: Record<UserRole, string> = {
  ADMIN: 'border-violet-200 bg-violet-50 text-violet-700',
  WAREHOUSE_MANAGER: 'border-blue-200 bg-blue-50 text-blue-700',
  DISPATCHER: 'border-amber-200 bg-amber-50 text-amber-700',
};
