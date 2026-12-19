import type { LucideIcon } from 'lucide-react';
import type { UserRole } from './auth';

export interface NavItem {
  path: string;
  label: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  end?: boolean;
  allowedRoles: UserRole[];
  plannedTask: string;
  description: string;
  plannedFeatures: string[];
  endpoints: string[];
}
