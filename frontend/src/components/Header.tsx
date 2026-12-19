import { Building2, Loader2, LogOut, Menu, User } from 'lucide-react';
import { ROLE_LABELS } from '../lib/roles';
import type { AuthUser } from '../types';

interface HeaderProps {
  title: string;
  subtitle?: string;
  currentUser?: AuthUser | null;
  onOpenMobileMenu: () => void;
  onLogout: () => void;
  isLoggingOut?: boolean;
}

export function Header({
  title,
  subtitle,
  currentUser = null,
  onOpenMobileMenu,
  onLogout,
  isLoggingOut = false,
}: HeaderProps) {
  const displayName = currentUser?.fullName ?? 'Người dùng';
  const roleLabel = currentUser ? ROLE_LABELS[currentUser.role] : '';
  const branchLabel = currentUser ? (currentUser.branch?.name ?? 'Toàn hệ thống') : '';

  return (
    <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:hidden"
          aria-label="Mở menu điều hướng"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold text-slate-900 sm:text-lg">{title}</h1>
          {subtitle && (
            <p className="hidden truncate text-xs text-slate-500 sm:block">{subtitle}</p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        {currentUser && (
          <div className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600 md:inline-flex">
            <Building2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span className="max-w-[180px] truncate">{branchLabel}</span>
          </div>
        )}

        <div className="flex items-center gap-2.5 border-l border-slate-200 pl-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500 ring-1 ring-slate-200">
            <User className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="hidden min-w-0 leading-tight sm:block">
            <p className="max-w-[180px] truncate text-sm font-medium text-slate-800">
              {displayName}
            </p>
            {roleLabel && (
              <p className="max-w-[180px] truncate text-[11px] text-slate-500">{roleLabel}</p>
            )}
          </div>

          <button
            type="button"
            onClick={onLogout}
            disabled={isLoggingOut}
            className="ml-1 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
            title="Đăng xuất"
            aria-label="Đăng xuất"
          >
            {isLoggingOut ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">Đăng xuất</span>
          </button>
        </div>
      </div>
    </header>
  );
}
