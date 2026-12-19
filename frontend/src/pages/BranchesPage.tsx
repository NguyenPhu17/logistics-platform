import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { branchesApi, getApiErrorMessage } from '../api';
import { BranchFormModal } from '../components/branches/BranchFormModal';
import { useAuth } from '../contexts';
import { cn } from '../lib/cn';
import type { BranchItem, CreateBranchPayload, UpdateBranchPayload } from '../types';

type StatusFilter = '' | 'true' | 'false';

const PAGE_LIMIT_OPTIONS = [10, 20, 50] as const;

const DATE_FORMATTER = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return DATE_FORMATTER.format(date);
}

export function BranchesPage() {
  const { user: currentUser } = useAuth();
  const isAdmin = currentUser?.role === 'ADMIN';

  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<number>(20);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('');

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [togglingBranchId, setTogglingBranchId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [editingBranch, setEditingBranch] = useState<BranchItem | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = searchInput.trim();
      setDebouncedSearch((prev) => {
        if (prev !== next) {
          setPage(1);
        }
        return next;
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchBranches = useCallback(
    async (options?: { silent?: boolean }) => {
      if (options?.silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage(null);

      try {
        const response = await branchesApi.listBranches({
          page,
          limit,
          search: debouncedSearch || undefined,
          isActive: statusFilter === '' ? undefined : statusFilter === 'true',
        });

        setBranches(response.data);
        setTotal(response.total);
      } catch (error) {
        setErrorMessage(getApiErrorMessage(error, 'Không thể tải danh sách chi nhánh.'));
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [page, limit, debouncedSearch, statusFilter],
  );

  useEffect(() => {
    void fetchBranches();
  }, [fetchBranches]);

  const handleResetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setStatusFilter('');
    setPage(1);
    setErrorMessage(null);
  };

  const handleOpenCreateModal = () => {
    setModalMode('create');
    setEditingBranch(null);
    setModalOpen(true);
  };

  const handleOpenEditModal = (target: BranchItem) => {
    setModalMode('edit');
    setEditingBranch(target);
    setModalOpen(true);
  };

  const handleCreateBranch = async (payload: CreateBranchPayload) => {
    const created = await branchesApi.createBranch(payload);
    setSuccessMessage(`Đã tạo chi nhánh ${created.code} - ${created.name}.`);
    if (page !== 1) {
      setPage(1);
    } else {
      await fetchBranches({ silent: true });
    }
  };

  const handleUpdateBranch = async (id: string, payload: UpdateBranchPayload) => {
    const updated = await branchesApi.updateBranch(id, payload);
    setSuccessMessage(`Đã cập nhật chi nhánh ${updated.code} - ${updated.name}.`);
    await fetchBranches({ silent: true });
  };

  const handleToggleActive = async (target: BranchItem) => {
    const nextActive = !target.isActive;
    if (!nextActive) {
      const confirmed = window.confirm(
        `Bạn có chắc muốn ngừng kích hoạt chi nhánh ${target.code} - ${target.name}?`,
      );
      if (!confirmed) {
        return;
      }
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setTogglingBranchId(target.id);
    try {
      const updated = await branchesApi.updateBranch(target.id, { isActive: nextActive });
      setBranches((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      if (statusFilter !== '' && updated.isActive !== (statusFilter === 'true')) {
        await fetchBranches({ silent: true });
      }
      setSuccessMessage(
        updated.isActive
          ? `Đã kích hoạt lại chi nhánh ${updated.code}.`
          : `Đã ngừng kích hoạt chi nhánh ${updated.code}.`,
      );
    } catch (error) {
      setErrorMessage(
        getApiErrorMessage(error, 'Không thể cập nhật trạng thái chi nhánh.'),
      );
    } finally {
      setTogglingBranchId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const startIndex = total === 0 ? 0 : (page - 1) * limit + 1;
  const endIndex = Math.min(page * limit, total);
  const hasActiveFilters = Boolean(searchInput.trim() || statusFilter);
  const columnCount = isAdmin ? 7 : 6;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm text-slate-500">
            Tổng cộng <span className="font-semibold text-slate-800">{total}</span> chi nhánh trong
            phạm vi đang lọc.
            {!isAdmin && ' (Chế độ chỉ đọc theo chi nhánh phụ trách)'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchBranches({ silent: true })}
            disabled={isLoading || isRefreshing}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw
              className={cn('h-4 w-4 text-slate-500', isRefreshing && 'animate-spin')}
              aria-hidden="true"
            />
            <span>Làm mới</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Thêm chi nhánh</span>
            </button>
          )}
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
          <div className="md:col-span-6">
            <label
              htmlFor="branch-search"
              className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-500"
            >
              Tìm kiếm
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="branch-search"
                type="text"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Tìm theo mã hoặc tên chi nhánh..."
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div className="md:col-span-4">
            <label
              htmlFor="branch-filter-status"
              className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-500"
            >
              Trạng thái
            </label>
            <select
              id="branch-filter-status"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value as StatusFilter);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">Tất cả</option>
              <option value="true">Hoạt động</option>
              <option value="false">Ngừng hoạt động</option>
            </select>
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
                  Mã chi nhánh
                </th>
                <th scope="col" className="px-4 py-3">
                  Tên chi nhánh
                </th>
                <th scope="col" className="px-4 py-3">
                  Địa chỉ
                </th>
                <th scope="col" className="px-4 py-3">
                  Số điện thoại
                </th>
                <th scope="col" className="px-4 py-3">
                  Trạng thái
                </th>
                <th scope="col" className="px-4 py-3">
                  Ngày tạo
                </th>
                {isAdmin && (
                  <th scope="col" className="px-4 py-3 text-right sm:px-6">
                    Thao tác
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {isLoading ? (
                <tr>
                  <td colSpan={columnCount} className="px-6 py-16 text-center">
                    <div className="flex flex-col items-center justify-center gap-2 text-slate-500">
                      <Loader2 className="h-6 w-6 animate-spin text-blue-600" aria-hidden="true" />
                      <span className="text-sm">Đang tải danh sách chi nhánh...</span>
                    </div>
                  </td>
                </tr>
              ) : branches.length === 0 ? (
                <tr>
                  <td colSpan={columnCount} className="px-6 py-16 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center justify-center">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                        <Building2 className="h-6 w-6" aria-hidden="true" />
                      </div>
                      <p className="mt-3 text-sm font-medium text-slate-900">
                        Không tìm thấy chi nhánh phù hợp
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {isAdmin
                          ? 'Thử thay đổi bộ lọc hoặc thêm chi nhánh mới.'
                          : 'Không có chi nhánh nào khớp với bộ lọc hiện tại.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                branches.map((item) => {
                  const isToggling = togglingBranchId === item.id;
                  return (
                    <tr key={item.id} className="transition-colors hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-3.5 sm:px-6">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800">
                          {item.code}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-medium text-slate-900">
                        {item.name}
                      </td>
                      <td className="max-w-xs px-4 py-3.5 text-slate-600">
                        <span className="line-clamp-2">{item.address}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-slate-600">
                        {item.phone || <span className="text-slate-400">—</span>}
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
                          {item.isActive ? 'Hoạt động' : 'Ngừng hoạt động'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-500">
                        {formatDate(item.createdAt)}
                      </td>
                      {isAdmin && (
                        <td className="whitespace-nowrap px-4 py-3.5 text-right sm:px-6">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(item)}
                              disabled={isToggling}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50"
                              title="Chỉnh sửa chi nhánh"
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
                              title={item.isActive ? 'Ngừng kích hoạt' : 'Kích hoạt lại'}
                            >
                              {isToggling ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : item.isActive ? (
                                <PowerOff className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <Power className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span>{item.isActive ? 'Ngừng kích hoạt' : 'Kích hoạt lại'}</span>
                            </button>
                          </div>
                        </td>
                      )}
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

      {isAdmin && (
        <BranchFormModal
          open={modalOpen}
          mode={modalMode}
          initialBranch={editingBranch}
          onClose={() => setModalOpen(false)}
          onCreate={handleCreateBranch}
          onUpdate={handleUpdateBranch}
        />
      )}
    </div>
  );
}
