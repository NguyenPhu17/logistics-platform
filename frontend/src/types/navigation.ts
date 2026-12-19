import type { LucideIcon } from 'lucide-react';

export interface NavItem {
  path: string;
  label: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  end?: boolean;
  plannedTask: string;
  description: string;
  plannedFeatures: string[];
  endpoints: string[];
}
