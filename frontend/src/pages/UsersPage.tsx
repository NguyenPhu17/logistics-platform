import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { getApiErrorMessage, usersApi } from '../api';
import { UserFormModal } from '../components/users/UserFormModal';
import { useAuth } from '../contexts';
import { cn } from '../lib/cn';
import { ROLE_BADGE_CLASSES, ROLE_LABELS, USER_ROLES } from '../lib/roles';
import type {
  BranchSummary,
  CreateUserPayload,
  UpdateUserPayload,
  UserItem,
  UserRole,
} from '../types';

type StatusFilter = '' | 'true' | 'false';
type RoleFilter = '' | UserRole;

const PAGE_LIMIT_OPTIONS = [10, 20, 50] as const;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CUSTOM_BRANCH_FILTER = '__custom__';

const DATE_FORMATTER = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function mergeBranches(
  existing: BranchSummary[],
  incoming: Array<BranchSummary | null | undefined>,
): BranchSummary[] {
  const map = new Map<string, BranchSummary>();
  for (const branch of existing) {
    map.set(branch.id, branch);
  }
  for (const branch of incoming) {
    if (branch) {
      map.set(branch.id, branch);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code));
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return DATE_FORMATTER.format(date);
}

export function UsersPage() {
  const { user: currentUser } = useAuth();

  const [users, setUsers] = useState<UserItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<number>(20);

  const [roleFilter, setRoleFilter] = useState<RoleFilter>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('');
  const [branchFilterSelect, setBranchFilterSelect] = useState('');
  const [customBranchFilter, setCustomBranchFilter] = useState('');

  const [knownBranches, setKnownBranches] = useState<BranchSummary[]>(() =>
    currentUser?.branch ? [currentUser.branch] : [],
  );

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [editingUser, setEditingUser] = useState<UserItem | null>(null);

  const activeBranchFilter =
    branchFilterSelect === CUSTOM_BRANCH_FILTER
      ? customBranchFilter.trim()
      : branchFilterSelect;

  const isCustomBranchFilterInvalid =
    branchFilterSelect === CUSTOM_BRANCH_FILTER &&
    activeBranchFilter.length > 0 &&
    !UUID_REGEX.test(activeBranchFilter);

  const fetchUsers = useCallback(
    async (options?: { silent?: boolean }) => {
      if (isCustomBranchFilterInvalid) {
        setErrorMessage('Bộ lọc branchId phải đúng định dạng UUID.');
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      if (options?.silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage(null);

      try {
        const response = await usersApi.listUsers({
          page,
          limit,
          role: roleFilter || undefined,
          isActive: statusFilter === '' ? undefined : statusFilter === 'true',
          branchId: activeBranchFilter || undefined,
        });

        setUsers(response.data);
        setTotal(response.total);
        setKnownBranches((prev) =>
          mergeBranches(
            prev,
            response.data.map((item) => item.branch),
          ),
        );
      } catch (error) {
        setErrorMessage(getApiErrorMessage(error, 'Không thể tải danh sách người dùng.'));
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [page, limit, roleFilter, statusFilter, activeBranchFilter, isCustomBranchFilterInvalid],
  );

  useEffect(() => {
    void fetchUsers();
  }, [fetchUsers]);

  const handleResetFilters = () => {
    setRoleFilter('');
    setStatusFilter('');
    setBranchFilterSelect('');
    setCustomBranchFilter('');
    setPage(1);
    setErrorMessage(null);
  };

  const handleOpenCreateModal = () => {
    setModalMode('create');
    setEditingUser(null);
    setModalOpen(true);
  };

  const handleOpenEditModal = (target: UserItem) => {
    setModalMode('edit');
    setEditingUser(target);
    setModalOpen(true);
  };

  const handleCreateUser = async (payload: CreateUserPayload) => {
    const created = await usersApi.createUser(payload);
    setKnownBranches((prev) => mergeBranches(prev, [created.branch]));
    setSuccessMessage(`Đã tạo tài khoản ${created.email}.`);
    if (page !== 1) {
      setPage(1);
    } else {
      await fetchUsers({ silent: true });
    }
  };

  const handleUpdateUser = async (id: string, payload: UpdateUserPayload) => {
    const updated = await usersApi.updateUser(id, payload);
    setKnownBranches((prev) => mergeBranches(prev, [updated.branch]));
    setSuccessMessage(`Đã cập nhật thông tin tài khoản ${updated.email}.`);
    await fetchUsers({ silent: true });
  };

  const handleToggleActive = async (target: UserItem) => {
    const nextActive = !target.isActive;
    if (currentUser?.id === target.id && !nextActive) {
      const confirmed = window.confirm(
        'Bạn đang khóa chính tài khoản quản trị hiện tại. Bạn có chắc muốn tiếp tục?',
      );
      if (!confirmed) {
        return;
      }
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setTogglingUserId(target.id);
    try {
      const updated = await usersApi.updateUser(target.id, { isActive: nextActive });
      setUsers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      if (statusFilter !== '' && updated.isActive !== (statusFilter === 'true')) {
        await fetchUsers({ silent: true });
      }
      setSuccessMessage(
        updated.isActive
          ? `Đã mở khóa tài khoản ${updated.email}.`
          : `Đã khóa tài khoản ${updated.email}.`,
      );
    } catch (error) {
      setErrorMessage(
        getApiErrorMessage(error, 'Không thể cập nhật trạng thái tài khoản.'),
      );
    } finally {
      setTogglingUserId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const startIndex = total === 0 ? 0 : (page - 1) * limit + 1;
  const endIndex = Math.min(page * limit, total);
  const hasActiveFilters = Boolean(roleFilter || statusFilter || branchFilterSelect);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm text-slate-500">
            Tổng cộng <span className="font-semibold text-slate-800">{total}</span> tài khoản trong
            phạm vi đang lọc.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchUsers({ silent: true })}
            disabled={isLoading || isRefreshing}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw
              className={cn('h-4 w-4 text-slate-500', isRefreshing && 'animate-spin')}
              aria-hidden="true"
            />
            <span>Làm mới</span>
          </button>

          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Tạo người dùng</span>
          </button>
        </div>
      </div>

      {successMessage && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>{successMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="rounded-md p-1 text-emerald-600 transition-colors hover:bg-emerald-100"
            aria-label="Đóng thông báo"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="rounded-md p-1 text-rose-600 transition-colors hover:bg-rose-100"
            aria-label="Đóng cảnh báo"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="grid gap-3 md:grid-cols-12 md:items-end">
          <div className="md:col-span-3">
            <label
              htmlFor="filter-role"
              className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-500"
            >
              Vai trò
            </label>
            <select
              id="filter-role"
              value={roleFilter}
              onChange={(event) => {
                setRoleFilter(event.target.value as RoleFilter);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">Tất cả vai trò</option>
              {USER_ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="filter-status"
              className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-500"
            >
              Trạng thái
            </label>
            <select
              id="filter-status"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value as StatusFilter);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="true">Đang hoạt động</option>
              <option value="false">Đã khóa</option>
            </select>
          </div>

          <div className="md:col-span-4">
            <label
              htmlFor="filter-branch"
              className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-500"
            >
              Chi nhánh
            </label>
            <select
              id="filter-branch"
              value={branchFilterSelect}
              onChange={(event) => {
                setBranchFilterSelect(event.target.value);
                if (event.target.value !== CUSTOM_BRANCH_FILTER) {
                  setCustomBranchFilter('');
                }
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">Tất cả chi nhánh</option>
              {knownBranches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.code} - {branch.name}
                </option>
              ))}
              <option value={CUSTOM_BRANCH_FILTER}>Nhập UUID chi nhánh...</option>
            </select>
            {branchFilterSelect === CUSTOM_BRANCH_FILTER && (
              <input
                type="text"
                value={customBranchFilter}
                onChange={(event) => {
                  setCustomBranchFilter(event.target.value);
                  setPage(1);
                }}
                placeholder="Dán UUID chi nhánh..."
                className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            )}
          </div>

          <div className="flex items-center justify-end md:col-span-2">
            <button
              type="button"
              onClick={handleResetFilters}
              disabled={!hasActiveFilters}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Đặt lại</span>
            </button>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3 sm:px-6">
                  Họ tên
                </th>
                <th scope="col" className="px-4 py-3">
                  Email
                </th>
                <th scope="col" className="px-4 py-3">
                  Vai trò
                </th>
                <th scope="col" className="px-4 py-3">
                  Chi nhánh
                </th>
                <th scope="col" className="px-4 py-3">
                  Trạng thái
                </th>
                <th scope="col" className="px-4 py-3">
                  Ngày tạo
                </th>
                <th scope="col" className="px-4 py-3 text-right sm:px-6">
                  Thao tác
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="px-6 py-16 text-center">
                    <div className="flex flex-col items-center justify-center gap-2 text-slate-500">
                      <Loader2 className="h-6 w-6 animate-spin text-blue-600" aria-hidden="true" />
                      <span className="text-sm">Đang tải danh sách người dùng...</span>
                    </div>
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-16 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center justify-center">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                        <Users className="h-6 w-6" aria-hidden="true" />
                      </div>
                      <p className="mt-3 text-sm font-medium text-slate-900">
                        Không tìm thấy người dùng phù hợp
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Thử thay đổi bộ lọc hoặc tạo tài khoản mới.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                users.map((item) => {
                  const isToggling = togglingUserId === item.id;
                  const isSelf = currentUser?.id === item.id;
                  return (
                    <tr key={item.id} className="transition-colors hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-3.5 sm:px-6">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-900">{item.fullName}</span>
                          {isSelf && (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                              Bạn
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-slate-600">
                        {item.email}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium',
                            ROLE_BADGE_CLASSES[item.role],
                          )}
                        >
                          {ROLE_LABELS[item.role]}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-slate-700">
                        {item.branch ? (
                          <span>
                            <span className="font-medium text-slate-900">{item.branch.code}</span>
                            <span className="text-slate-500"> - {item.branch.name}</span>
                          </span>
                        ) : (
                          <span className="text-slate-500">Toàn hệ thống</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium',
                            item.isActive
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-rose-200 bg-rose-50 text-rose-700',
                          )}
                        >
                          <span
                            className={cn(
                              'h-1.5 w-1.5 rounded-full',
                              item.isActive ? 'bg-emerald-500' : 'bg-rose-500',
                            )}
                            aria-hidden="true"
                          />
                          {item.isActive ? 'Hoạt động' : 'Đã khóa'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-500">
                        {formatDate(item.createdAt)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right sm:px-6">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(item)}
                            disabled={isToggling}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50"
                            title="Chỉnh sửa người dùng"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Sửa</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleToggleActive(item)}
                            disabled={isToggling}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50',
                              item.isActive
                                ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100',
                            )}
                            title={item.isActive ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}
                          >
                            {isToggling ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : item.isActive ? (
                              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{item.isActive ? 'Khóa' : 'Mở khóa'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span>
              Hiển thị <span className="font-medium text-slate-900">{startIndex}</span>–
              <span className="font-medium text-slate-900">{endIndex}</span> trong tổng số{' '}
              <span className="font-medium text-slate-900">{total}</span>
            </span>
            <label className="inline-flex items-center gap-1.5">
              <span>Mỗi trang</span>
              <select
                value={limit}
                onChange={(event) => {
                  setLimit(Number(event.target.value));
                  setPage(1);
                }}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
              >
                {PAGE_LIMIT_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((prev) => Math.max(1, prev - 1))}
              disabled={page <= 1 || isLoading}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Trước</span>
            </button>
            <span className="px-2 text-xs font-medium text-slate-700">
              Trang {page} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
              disabled={page >= totalPages || isLoading}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>Sau</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      <UserFormModal
        open={modalOpen}
        mode={modalMode}
        initialUser={editingUser}
        branches={knownBranches}
        onClose={() => setModalOpen(false)}
        onCreate={handleCreateUser}
        onUpdate={handleUpdateUser}
      />
    </div>
  );
}
