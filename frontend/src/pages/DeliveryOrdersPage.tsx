import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Eye,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { branchesApi, deliveryOrdersApi, getApiErrorMessage, productsApi } from '../api';
import {
  CreateDeliveryOrderModal,
  DeliveryOrderDetailModal,
  DeliveryStatusBadge,
  RealtimeStatusBadge,
} from '../components/delivery-orders';
import { formatDateTime, formatNumber, InventoryPagination } from '../components/inventory';
import { useAuth, useRealtime } from '../contexts';
import { cn } from '../lib/cn';
import { DELIVERY_STATUS_META, DELIVERY_STATUS_ORDER } from '../lib/deliveryStatus';
import { ROLE_LABELS } from '../lib/roles';
import type {
  BranchItem,
  DeliveryOrderDetail,
  DeliveryOrderSummary,
  DeliveryOrderUserSummary,
  DeliveryStatus,
  ProductItem,
} from '../types';

type StatusFilter = 'ALL' | DeliveryStatus;

export function DeliveryOrdersPage() {
  const { user: currentUser } = useAuth();
  const { subscribeDeliveryCreated, subscribeDeliveryStatusUpdated } = useRealtime();

  const isAdmin = currentUser?.role === 'ADMIN';
  const canCreate =
    currentUser?.role === 'ADMIN' ||
    currentUser?.role === 'WAREHOUSE_MANAGER' ||
    currentUser?.role === 'DISPATCHER';
  const lockedBranchId = isAdmin ? '' : (currentUser?.branchId ?? '');

  const [orders, setOrders] = useState<DeliveryOrderSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [branchFilter, setBranchFilter] = useState('');
  const [myOrdersOnly, setMyOrdersOnly] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [detailRefreshSignal, setDetailRefreshSignal] = useState(0);

  const [knownUsersByBranch, setKnownUsersByBranch] = useState<
    Record<string, DeliveryOrderUserSummary[]>
  >({});

  const selectedOrderIdRef = useRef<string | null>(null);
  useEffect(() => {
    selectedOrderIdRef.current = selectedOrderId;
  }, [selectedOrderId]);

  const effectiveBranchId = isAdmin ? branchFilter : lockedBranchId;
  const effectiveAssignedTo = myOrdersOnly && currentUser ? currentUser.id : undefined;

  // Debounce search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = searchInput.trim();
      setSearchQuery((prev) => {
        if (prev !== trimmed) {
          setPage(1);
        }
        return trimmed;
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Load reference data (branches for ADMIN, active products for create modal)
  useEffect(() => {
    let cancelled = false;

    const loadReferenceData = async () => {
      try {
        const [productsRes, branchesRes] = await Promise.all([
          productsApi.listProducts({ isActive: true, limit: 100 }),
          isAdmin ? branchesApi.listBranches({ limit: 100 }) : Promise.resolve(null),
        ]);
        if (!cancelled) {
          setProducts(productsRes.data);
          if (branchesRes) {
            setBranches(branchesRes.data);
          }
        }
      } catch {
        // Non-blocking reference fetch; modal surfaces validation if missing.
      }
    };

    void loadReferenceData();
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const mergeKnownUsers = useCallback((items: DeliveryOrderSummary[]) => {
    if (items.length === 0) {
      return;
    }
    setKnownUsersByBranch((prev) => {
      const next: Record<string, DeliveryOrderUserSummary[]> = { ...prev };
      let changed = false;

      for (const order of items) {
        const existing = next[order.branchId] ? [...next[order.branchId]] : [];
        const idSet = new Set(existing.map((u) => u.id));
        let branchChanged = false;
        const candidates: DeliveryOrderUserSummary[] = [order.creator];
        if (order.assignee) {
          candidates.push(order.assignee);
        }
        for (const candidate of candidates) {
          if (!idSet.has(candidate.id)) {
            existing.push(candidate);
            idSet.add(candidate.id);
            branchChanged = true;
            changed = true;
          }
        }
        if (branchChanged) {
          next[order.branchId] = existing;
        }
      }

      return changed ? next : prev;
    });
  }, []);

  const hasLoadedOnceRef = useRef(false);

  const fetchOrders = useCallback(
    async (options: { silent?: boolean } = {}) => {
      const isSilent = options.silent ?? hasLoadedOnceRef.current;
      if (isSilent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage(null);

      try {
        const response = await deliveryOrdersApi.listOrders({
          page,
          limit,
          branchId: effectiveBranchId || undefined,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          assignedTo: effectiveAssignedTo,
          search: searchQuery || undefined,
        });
        setOrders(response.data);
        setTotal(response.total);
        mergeKnownUsers(response.data);
        hasLoadedOnceRef.current = true;
      } catch (error) {
        setErrorMessage(getApiErrorMessage(error, 'Không thể tải danh sách đơn giao hàng.'));
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [page, limit, effectiveBranchId, statusFilter, effectiveAssignedTo, searchQuery, mergeKnownUsers],
  );

  useEffect(() => {
    void fetchOrders();
  }, [fetchOrders]);

  // Keep latest fetchOrders in ref so socket subscription stays stable (no stale closures)
  const fetchOrdersRef = useRef(fetchOrders);
  useEffect(() => {
    fetchOrdersRef.current = fetchOrders;
  }, [fetchOrders]);

  useEffect(() => {
    const unsubscribeCreated = subscribeDeliveryCreated(() => {
      void fetchOrdersRef.current({ silent: true });
    });

    const unsubscribeStatusUpdated = subscribeDeliveryStatusUpdated((event) => {
      void fetchOrdersRef.current({ silent: true });
      if (selectedOrderIdRef.current && selectedOrderIdRef.current === event.orderId) {
        setDetailRefreshSignal((prev) => prev + 1);
      }
    });

    return () => {
      unsubscribeCreated();
      unsubscribeStatusUpdated();
    };
  }, [subscribeDeliveryCreated, subscribeDeliveryStatusUpdated]);

  const handleResetFilters = () => {
    setStatusFilter('ALL');
    if (isAdmin) {
      setBranchFilter('');
    }
    setMyOrdersOnly(false);
    setSearchInput('');
    setSearchQuery('');
    setPage(1);
  };

  const hasActiveFilters =
    statusFilter !== 'ALL' ||
    (isAdmin && branchFilter !== '') ||
    myOrdersOnly ||
    searchInput.trim().length > 0;

  const handleOrderCreated = (created: DeliveryOrderDetail) => {
    setCreateModalOpen(false);
    setSuccessMessage(`Đã tạo đơn giao hàng ${created.orderCode} thành công.`);
    mergeKnownUsers([created]);
    if (page === 1) {
      void fetchOrders({ silent: true });
    } else {
      setPage(1);
    }
    setSelectedOrderId(created.id);
  };

  const handleOrderUpdated = (updated: DeliveryOrderDetail) => {
    mergeKnownUsers([updated]);
    void fetchOrders({ silent: true });
  };

  const selectedOrderBranchId = useMemo(() => {
    if (!selectedOrderId) {
      return '';
    }
    const found = orders.find((item) => item.id === selectedOrderId);
    return found?.branchId ?? lockedBranchId;
  }, [selectedOrderId, orders, lockedBranchId]);

  const knownBranchUsers = useMemo<DeliveryOrderUserSummary[]>(() => {
    if (!selectedOrderBranchId) {
      return [];
    }
    return knownUsersByBranch[selectedOrderBranchId] ?? [];
  }, [selectedOrderBranchId, knownUsersByBranch]);

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Top toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <Truck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900">Danh sách đơn giao hàng</h2>
              <RealtimeStatusBadge />
            </div>
            <p className="text-xs text-slate-500">
              Tổng cộng <span className="font-semibold text-slate-700">{formatNumber(total)}</span>{' '}
              đơn phù hợp · Tự động đồng bộ theo thời gian thực.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchOrders({ silent: true })}
            disabled={isRefreshing || isLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')}
              aria-hidden="true"
            />
            <span>Làm mới</span>
          </button>

          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setSuccessMessage(null);
                setCreateModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white shadow-sm transition-colors hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tạo đơn mới</span>
            </button>
          )}
        </div>
      </div>

      {/* Banners */}
      {successMessage && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>{successMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="rounded p-1 text-emerald-600 hover:bg-emerald-100"
            aria-label="Đóng thông báo"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="rounded p-1 text-rose-600 hover:bg-rose-100"
            aria-label="Đóng cảnh báo"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Main card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {/* Status filter pills */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
          <button
            type="button"
            onClick={() => {
              setStatusFilter('ALL');
              setPage(1);
            }}
            className={cn(
              'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
              statusFilter === 'ALL'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100',
            )}
          >
            Tất cả
          </button>
          {DELIVERY_STATUS_ORDER.map((status) => {
            const meta = DELIVERY_STATUS_META[status];
            const active = statusFilter === status;
            return (
              <button
                key={status}
                type="button"
                onClick={() => {
                  setStatusFilter(status);
                  setPage(1);
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                  active
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100',
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    active ? 'bg-white' : meta.dotClassName,
                  )}
                  aria-hidden="true"
                />
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>

        {/* Search & secondary filters */}
        <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1 sm:max-w-sm">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Tìm mã đơn, tên hoặc SĐT người nhận..."
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setSearchQuery('');
                    setPage(1);
                  }}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {isAdmin ? (
              <select
                value={branchFilter}
                onChange={(event) => {
                  setBranchFilter(event.target.value);
                  setPage(1);
                }}
                aria-label="Lọc theo chi nhánh"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="">Tất cả chi nhánh</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.code} — {branch.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600">
                <Building2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>
                  {currentUser?.branch
                    ? `${currentUser.branch.code} — ${currentUser.branch.name}`
                    : 'Chi nhánh của bạn'}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setMyOrdersOnly((prev) => !prev);
                setPage(1);
              }}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap',
                myOrdersOnly
                  ? 'border-blue-300 bg-blue-50 text-blue-700'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
              )}
            >
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Đơn của tôi</span>
            </button>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Đặt lại bộ lọc</span>
            </button>
          )}
        </div>

        {/* Orders Table */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Mã đơn</th>
                <th className="px-4 py-3">Chi nhánh</th>
                <th className="px-4 py-3">Người nhận & SĐT</th>
                <th className="px-4 py-3 text-right">Dòng / Tổng SL</th>
                <th className="px-4 py-3">Phụ trách</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3">Cập nhật lúc</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-14 text-center text-sm text-slate-500">
                    <div className="inline-flex items-center gap-2">
                      <Loader2 className="h-5 w-5 animate-spin text-blue-600" aria-hidden="true" />
                      <span>Đang tải danh sách đơn giao hàng...</span>
                    </div>
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-14 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center gap-2 text-slate-500">
                      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                        <Truck className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <p className="text-sm font-medium text-slate-700">
                        Không có đơn giao hàng nào
                      </p>
                      <p className="text-xs text-slate-500">
                        {hasActiveFilters
                          ? 'Thử thay đổi hoặc đặt lại bộ lọc để xem các đơn khác.'
                          : 'Bấm "Tạo đơn mới" để bắt đầu điều phối giao hàng.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                orders.map((order) => (
                  <tr
                    key={order.id}
                    className="transition-colors hover:bg-slate-50/80"
                  >
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setSelectedOrderId(order.id)}
                        className="font-mono text-xs font-semibold text-blue-600 hover:text-blue-800 hover:underline"
                      >
                        {order.orderCode}
                      </button>
                      <p className="mt-0.5 text-[11px] text-slate-400">v{order.version}</p>
                    </td>

                    <td className="px-4 py-3">
                      <p className="text-xs font-medium text-slate-900">{order.branch.name}</p>
                      <p className="font-mono text-[11px] text-slate-500">{order.branch.code}</p>
                    </td>

                    <td className="px-4 py-3">
                      <p className="text-xs font-medium text-slate-900">{order.recipientName}</p>
                      <p className="text-[11px] text-slate-500">{order.recipientPhone}</p>
                    </td>

                    <td className="px-4 py-3 text-right">
                      <p className="text-xs font-semibold text-slate-900">
                        {formatNumber(order.totalQuantity)}
                      </p>
                      <p className="text-[11px] text-slate-500">{order.itemCount} dòng</p>
                    </td>

                    <td className="px-4 py-3">
                      {order.assignee ? (
                        <div>
                          <p className="text-xs font-medium text-slate-800">
                            {order.assignee.fullName}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {ROLE_LABELS[order.assignee.role]}
                          </p>
                        </div>
                      ) : (
                        <span className="text-xs italic text-slate-400">Chưa gán</span>
                      )}
                    </td>

                    <td className="px-4 py-3">
                      <DeliveryStatusBadge status={order.status} />
                    </td>

                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {formatDateTime(order.updatedAt)}
                    </td>

                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedOrderId(order.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Chi tiết</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <InventoryPagination
          page={page}
          limit={limit}
          total={total}
          isLoading={isLoading || isRefreshing}
          onPageChange={setPage}
          onLimitChange={(nextLimit) => {
            setLimit(nextLimit);
            setPage(1);
          }}
        />
      </div>

      {/* Modals */}
      <CreateDeliveryOrderModal
        open={createModalOpen}
        currentUser={currentUser}
        branches={branches}
        products={products}
        onClose={() => setCreateModalOpen(false)}
        onSuccess={handleOrderCreated}
      />

      <DeliveryOrderDetailModal
        orderId={selectedOrderId}
        refreshSignal={detailRefreshSignal}
        currentUser={currentUser}
        knownBranchUsers={knownBranchUsers}
        onClose={() => setSelectedOrderId(null)}
        onOrderUpdated={handleOrderUpdated}
      />
    </div>
  );
}
