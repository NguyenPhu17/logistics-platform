import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  PackageOpen,
  RefreshCw,
  Truck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { branchesApi, deliveryOrdersApi, getApiErrorMessage, inventoryApi } from '../api';
import { DeliveryStatusBadge, RealtimeStatusBadge } from '../components/delivery-orders';
import {
  formatDateOnly,
  formatDateTime,
  formatNumber,
  getExpiryBadgeMeta,
} from '../components/inventory';
import { useAuth, useRealtime } from '../contexts';
import { cn } from '../lib/cn';
import { ROLE_BADGE_CLASSES, ROLE_LABELS } from '../lib/roles';
import { NAV_ITEMS } from '../routes/navigation';
import type {
  BatchItem,
  BranchItem,
  DeliveryOrderSummary,
  DeliveryStatus,
  InventorySummaryItem,
} from '../types';

type AlertTab = 'expiring' | 'lowStock';

interface OrderStatusCounts {
  PENDING: number;
  PICKING: number;
  SHIPPING: number;
  DELIVERED: number;
  FAILED: number;
}

interface DashboardData {
  lowStockTotal: number;
  lowStockItems: InventorySummaryItem[];
  expiringTotal: number;
  expiringBatches: BatchItem[];
  orderCounts: OrderStatusCounts;
  recentOrders: DeliveryOrderSummary[];
  lastUpdatedAt: string;
}

const INITIAL_ORDER_COUNTS: OrderStatusCounts = {
  PENDING: 0,
  PICKING: 0,
  SHIPPING: 0,
  DELIVERED: 0,
  FAILED: 0,
};

const REALTIME_DEBOUNCE_MS = 400;
const EXPIRING_WINDOW_DAYS = 30;
const CRITICAL_EXPIRY_DAYS = 7;

const QUICK_ACTION_DESCRIPTIONS: Record<string, string> = {
  '/inventory': 'Theo dõi tồn kho, lô FEFO và nhập/xuất kho',
  '/delivery-orders': 'Tạo đơn, phân bổ và cập nhật trạng thái giao',
  '/products': 'Tra cứu SKU và ngưỡng tồn kho tối thiểu',
  '/branches': 'Quản trị danh sách và trạng thái chi nhánh',
  '/reports': 'Xuất báo cáo Excel / PDF xử lý nền',
  '/users': 'Quản lý tài khoản nhân viên và phân quyền',
};

function getDashboardExpiryMeta(expiredAt: string | null | undefined) {
  const base = getExpiryBadgeMeta(expiredAt, EXPIRING_WINDOW_DAYS);
  if (base.daysLeft === null) {
    return base;
  }
  if (base.daysLeft <= CRITICAL_EXPIRY_DAYS) {
    return {
      ...base,
      className: 'bg-rose-50 text-rose-700 ring-rose-600/20',
    };
  }
  if (base.daysLeft <= EXPIRING_WINDOW_DAYS) {
    return {
      ...base,
      className: 'bg-amber-50 text-amber-700 ring-amber-600/20',
    };
  }
  return base;
}

function DashboardSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Đang tải dữ liệu tổng quan">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={index}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex items-start justify-between">
              <div className="h-4 w-28 animate-pulse rounded bg-slate-200" />
              <div className="h-10 w-10 animate-pulse rounded-xl bg-slate-100" />
            </div>
            <div className="mt-4 h-8 w-20 animate-pulse rounded bg-slate-200" />
            <div className="mt-3 h-3 w-40 animate-pulse rounded bg-slate-100" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-7">
          <div className="h-5 w-44 animate-pulse rounded bg-slate-200" />
          <div className="mt-4 space-y-3">
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="h-12 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-5">
          <div className="h-5 w-36 animate-pulse rounded bg-slate-200" />
          <div className="mt-4 h-9 w-full animate-pulse rounded-lg bg-slate-100" />
          <div className="mt-4 space-y-3">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="h-14 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DashboardPage() {
  const { user: currentUser } = useAuth();
  const {
    subscribeDeliveryCreated,
    subscribeDeliveryStatusUpdated,
    subscribeInventoryUpdated,
  } = useRealtime();

  const isAdmin = currentUser?.role === 'ADMIN';
  const lockedBranchId = isAdmin ? '' : (currentUser?.branchId ?? '');

  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [branchFilter, setBranchFilter] = useState('');
  const [activeAlertTab, setActiveAlertTab] = useState<AlertTab>('expiring');

  const [data, setData] = useState<DashboardData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const effectiveBranchId = isAdmin ? branchFilter : lockedBranchId;
  const requestIdRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const effectiveBranchIdRef = useRef(effectiveBranchId);

  useEffect(() => {
    effectiveBranchIdRef.current = effectiveBranchId;
  }, [effectiveBranchId]);

  useEffect(() => {
    if (!isAdmin) {
      setBranches([]);
      return;
    }

    let cancelled = false;
    branchesApi
      .listBranches({ page: 1, limit: 100 })
      .then((res) => {
        if (!cancelled) {
          setBranches(res.data);
        }
      })
      .catch(() => {
        // Non-blocking: admin can still view global data if branch list fails to load.
      });

    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const fetchDashboard = useCallback(
    async (options: { silent?: boolean } = {}) => {
      const requestId = ++requestIdRef.current;
      const isSilent = options.silent ?? hasLoadedOnceRef.current;

      if (isSilent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage(null);

      const branchParam = effectiveBranchId || undefined;

      try {
        const statuses: readonly DeliveryStatus[] = [
          'PENDING',
          'PICKING',
          'SHIPPING',
          'DELIVERED',
          'FAILED',
        ];

        const [lowStockRes, expiringRes, recentOrdersRes, ...statusCountResults] =
          await Promise.all([
            inventoryApi.getSummary({
              branchId: branchParam,
              lowStockOnly: true,
              page: 1,
              limit: 5,
            }),
            inventoryApi.listBatches({
              branchId: branchParam,
              expiringWithinDays: EXPIRING_WINDOW_DAYS,
              inStockOnly: true,
              page: 1,
              limit: 5,
            }),
            deliveryOrdersApi.listOrders({
              branchId: branchParam,
              page: 1,
              limit: 6,
            }),
            ...statuses.map((status) =>
              deliveryOrdersApi.listOrders({
                branchId: branchParam,
                status,
                page: 1,
                limit: 1,
              }),
            ),
          ]);

        if (requestId !== requestIdRef.current) {
          return;
        }

        const orderCounts: OrderStatusCounts = {
          PENDING: statusCountResults[0]?.total ?? 0,
          PICKING: statusCountResults[1]?.total ?? 0,
          SHIPPING: statusCountResults[2]?.total ?? 0,
          DELIVERED: statusCountResults[3]?.total ?? 0,
          FAILED: statusCountResults[4]?.total ?? 0,
        };

        setData({
          lowStockTotal: lowStockRes.total,
          lowStockItems: lowStockRes.data,
          expiringTotal: expiringRes.total,
          expiringBatches: expiringRes.data,
          orderCounts,
          recentOrders: recentOrdersRes.data,
          lastUpdatedAt: new Date().toISOString(),
        });
        hasLoadedOnceRef.current = true;
      } catch (error) {
        if (requestId !== requestIdRef.current) {
          return;
        }
        setErrorMessage(
          getApiErrorMessage(error, 'Không thể tải dữ liệu tổng quan. Vui lòng thử lại.'),
        );
      } finally {
        if (requestId === requestIdRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [effectiveBranchId],
  );

  useEffect(() => {
    void fetchDashboard();
  }, [fetchDashboard]);

  const fetchDashboardRef = useRef(fetchDashboard);
  useEffect(() => {
    fetchDashboardRef.current = fetchDashboard;
  }, [fetchDashboard]);

  const scheduleSilentRefresh = useCallback((eventBranchId?: string) => {
    const activeBranchId = effectiveBranchIdRef.current;
    if (activeBranchId && eventBranchId && eventBranchId !== activeBranchId) {
      return;
    }
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void fetchDashboardRef.current({ silent: true });
    }, REALTIME_DEBOUNCE_MS);
  }, []);

  useEffect(() => {
    const unsubscribeCreated = subscribeDeliveryCreated((event) => {
      scheduleSilentRefresh(event.branchId);
    });
    const unsubscribeStatusUpdated = subscribeDeliveryStatusUpdated((event) => {
      scheduleSilentRefresh(event.branchId);
    });
    const unsubscribeInventoryUpdated = subscribeInventoryUpdated((event) => {
      scheduleSilentRefresh(event.branchId);
    });

    return () => {
      unsubscribeCreated();
      unsubscribeStatusUpdated();
      unsubscribeInventoryUpdated();
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [
    subscribeDeliveryCreated,
    subscribeDeliveryStatusUpdated,
    subscribeInventoryUpdated,
    scheduleSilentRefresh,
  ]);

  const quickActions = useMemo(() => {
    if (!currentUser) {
      return [];
    }
    return NAV_ITEMS.filter(
      (item) => item.path !== '/' && item.allowedRoles.includes(currentUser.role),
    );
  }, [currentUser]);

  const orderCounts = data?.orderCounts ?? INITIAL_ORDER_COUNTS;
  const activeOrdersTotal = orderCounts.PENDING + orderCounts.PICKING + orderCounts.SHIPPING;
  const totalOrders = activeOrdersTotal + orderCounts.DELIVERED + orderCounts.FAILED;
  const completionRate =
    totalOrders > 0 ? Math.round((orderCounts.DELIVERED / totalOrders) * 100) : null;

  const selectedBranchLabel = useMemo(() => {
    if (!isAdmin) {
      if (currentUser?.branch) {
        return `${currentUser.branch.name} (${currentUser.branch.code})`;
      }
      return 'Chưa gán chi nhánh';
    }
    if (!branchFilter) {
      return 'Tất cả chi nhánh';
    }
    const found = branches.find((branch) => branch.id === branchFilter);
    return found ? `${found.name} (${found.code})` : 'Chi nhánh đã chọn';
  }, [isAdmin, currentUser?.branch, branchFilter, branches]);

  const displayName = currentUser?.fullName ?? 'bạn';
  const showBranchColumn = isAdmin && !branchFilter;

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Header & filter bar */}
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">
              Xin chào, {displayName}
            </h2>
            {currentUser && (
              <span
                className={cn(
                  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium',
                  ROLE_BADGE_CLASSES[currentUser.role],
                )}
              >
                {ROLE_LABELS[currentUser.role]}
              </span>
            )}
            <RealtimeStatusBadge />
          </div>
          <p className="text-xs text-slate-500">
            Phạm vi dữ liệu:{' '}
            <span className="font-medium text-slate-700">{selectedBranchLabel}</span>
            {data?.lastUpdatedAt && (
              <>
                {' '}
                · Cập nhật lúc{' '}
                <span className="tabular-nums font-medium text-slate-600">
                  {formatDateTime(data.lastUpdatedAt)}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isAdmin ? (
            <div className="relative flex items-center">
              <Building2
                className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <select
                value={branchFilter}
                onChange={(event) => setBranchFilter(event.target.value)}
                aria-label="Lọc theo chi nhánh"
                className="h-9 rounded-lg border border-slate-300 bg-white pl-9 pr-8 text-xs font-medium text-slate-700 transition-colors hover:border-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="">Tất cả chi nhánh</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name} ({branch.code})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700">
              <Building2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span className="max-w-[220px] truncate">{selectedBranchLabel}</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => void fetchDashboard({ silent: Boolean(data) })}
            disabled={isLoading || isRefreshing}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', (isLoading || isRefreshing) && 'animate-spin')}
              aria-hidden="true"
            />
            <span>Làm mới</span>
          </button>
        </div>
      </section>

      {/* Error banner */}
      {errorMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchDashboard({ silent: Boolean(data) })}
              disabled={isLoading || isRefreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50"
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', (isLoading || isRefreshing) && 'animate-spin')}
                aria-hidden="true"
              />
              <span>Thử lại</span>
            </button>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="rounded p-1 text-rose-600 hover:bg-rose-100"
              aria-label="Đóng cảnh báo"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {isLoading && !data ? (
        <DashboardSkeleton />
      ) : data ? (
        <>
          {/* 4 KPI Summary Cards */}
          <section
            aria-label="Chỉ số vận hành chính"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            {/* Card 1: Low stock */}
            <Link
              to="/inventory"
              className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all hover:border-amber-300 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">Sản phẩm tồn thấp</p>
                  <p
                    className={cn(
                      'mt-2 text-3xl font-bold tracking-tight tabular-nums',
                      data.lowStockTotal > 0 ? 'text-amber-600' : 'text-slate-900',
                    )}
                  >
                    {formatNumber(data.lowStockTotal)}
                  </p>
                </div>
                <div
                  className={cn(
                    'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1',
                    data.lowStockTotal > 0
                      ? 'bg-amber-50 text-amber-600 ring-amber-100'
                      : 'bg-slate-50 text-slate-400 ring-slate-200',
                  )}
                >
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                <span className="text-slate-500">Dưới ngưỡng tồn tối thiểu</span>
                <ArrowRight
                  className="h-3.5 w-3.5 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-amber-600"
                  aria-hidden="true"
                />
              </div>
            </Link>

            {/* Card 2: Expiring batches */}
            <Link
              to="/inventory"
              className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all hover:border-rose-300 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Lô sắp hết hạn ({EXPIRING_WINDOW_DAYS} ngày)
                  </p>
                  <p
                    className={cn(
                      'mt-2 text-3xl font-bold tracking-tight tabular-nums',
                      data.expiringTotal > 0 ? 'text-rose-600' : 'text-slate-900',
                    )}
                  >
                    {formatNumber(data.expiringTotal)}
                  </p>
                </div>
                <div
                  className={cn(
                    'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1',
                    data.expiringTotal > 0
                      ? 'bg-rose-50 text-rose-600 ring-rose-100'
                      : 'bg-slate-50 text-slate-400 ring-slate-200',
                  )}
                >
                  <CalendarClock className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                <span className="text-slate-500">Lô còn tồn kho cần ưu tiên FEFO</span>
                <ArrowRight
                  className="h-3.5 w-3.5 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-rose-600"
                  aria-hidden="true"
                />
              </div>
            </Link>

            {/* Card 3: Active delivery orders */}
            <Link
              to="/delivery-orders"
              className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all hover:border-blue-300 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">Đơn đang xử lý</p>
                  <p className="mt-2 text-3xl font-bold tracking-tight text-blue-600 tabular-nums">
                    {formatNumber(activeOrdersTotal)}
                  </p>
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
                  <Truck className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
                <span className="truncate text-slate-600 tabular-nums">
                  Chờ lấy {formatNumber(orderCounts.PENDING)} · Đang soạn{' '}
                  {formatNumber(orderCounts.PICKING)} · Đang giao{' '}
                  {formatNumber(orderCounts.SHIPPING)}
                </span>
                <ArrowRight
                  className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-blue-600"
                  aria-hidden="true"
                />
              </div>
            </Link>

            {/* Card 4: Delivered / Failed orders */}
            <Link
              to="/delivery-orders"
              className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all hover:border-emerald-300 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">Đơn hoàn tất / thất bại</p>
                  <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                    <span className="text-3xl font-bold tracking-tight text-emerald-600">
                      {formatNumber(orderCounts.DELIVERED)}
                    </span>
                    <span className="text-sm font-semibold text-slate-400">/</span>
                    <span
                      className={cn(
                        'text-xl font-semibold',
                        orderCounts.FAILED > 0 ? 'text-rose-600' : 'text-slate-500',
                      )}
                    >
                      {formatNumber(orderCounts.FAILED)}
                    </span>
                  </div>
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
                <span className="truncate text-slate-600 tabular-nums">
                  {completionRate !== null
                    ? `Tỷ lệ hoàn tất: ${completionRate}% (${formatNumber(totalOrders)} đơn)`
                    : 'Chưa có đơn giao hàng'}
                </span>
                <ArrowRight
                  className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-600"
                  aria-hidden="true"
                />
              </div>
            </Link>
          </section>

          {/* Main 2-column focus area */}
          <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            {/* Left: Recent Delivery Orders */}
            <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm xl:col-span-7">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Đơn giao hàng gần đây</h3>
                  <p className="text-xs text-slate-500">
                    {data.recentOrders.length > 0
                      ? `Hiển thị ${data.recentOrders.length} đơn mới nhất`
                      : 'Chưa có đơn giao hàng phát sinh'}
                  </p>
                </div>
                <Link
                  to="/delivery-orders"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-blue-600 transition-colors hover:bg-blue-50"
                >
                  <span>Xem tất cả</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>

              {data.recentOrders.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                    <Truck className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <p className="mt-3 text-sm font-medium text-slate-700">Chưa có đơn giao hàng</p>
                  <p className="mt-1 max-w-xs text-xs text-slate-500">
                    Khi có đơn giao hàng mới trong phạm vi chi nhánh, danh sách sẽ tự động hiển thị tại đây.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px] divide-y divide-slate-100 text-left text-sm">
                    <thead className="bg-slate-50/75 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-5 py-3">Mã đơn</th>
                        <th className="px-4 py-3">Người nhận</th>
                        <th className="px-4 py-3 text-right">Tổng SL</th>
                        <th className="px-4 py-3">Trạng thái</th>
                        <th className="px-5 py-3 text-right">Cập nhật</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.recentOrders.map((order) => (
                        <tr key={order.id} className="transition-colors hover:bg-slate-50/80">
                          <td className="px-5 py-3 align-middle">
                            <Link
                              to="/delivery-orders"
                              className="font-mono text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline"
                            >
                              {order.orderCode}
                            </Link>
                            {showBranchColumn && (
                              <p className="mt-0.5 text-[11px] text-slate-400">
                                {order.branch.code}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 align-middle">
                            <p className="max-w-[180px] truncate text-xs font-medium text-slate-800">
                              {order.recipientName}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                              {order.recipientPhone}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-right align-middle text-xs font-semibold text-slate-700 tabular-nums">
                            {formatNumber(order.totalQuantity)}
                          </td>
                          <td className="px-4 py-3 align-middle">
                            <DeliveryStatusBadge status={order.status} />
                          </td>
                          <td className="px-5 py-3 text-right align-middle text-xs text-slate-500 whitespace-nowrap tabular-nums">
                            {formatDateTime(order.updatedAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Right: Warehouse Alerts (2 tabs) */}
            <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm xl:col-span-5">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Cảnh báo kho</h3>
                  <p className="text-xs text-slate-500">
                    Theo dõi nhanh lô cận hạn và sản phẩm sắp hết hàng
                  </p>
                </div>
                <Link
                  to="/inventory"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-blue-600 transition-colors hover:bg-blue-50"
                >
                  <span>Xem tồn kho</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>

              {/* Tab switcher */}
              <div
                role="tablist"
                aria-label="Loại cảnh báo kho"
                className="grid grid-cols-2 gap-1.5 border-b border-slate-100 bg-slate-50/70 p-2"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeAlertTab === 'expiring'}
                  onClick={() => setActiveAlertTab('expiring')}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-all',
                    activeAlertTab === 'expiring'
                      ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200'
                      : 'text-slate-600 hover:bg-white/60 hover:text-slate-900',
                  )}
                >
                  <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Sắp hết hạn</span>
                  <span
                    className={cn(
                      'inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
                      data.expiringTotal > 0
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-slate-200/70 text-slate-600',
                    )}
                  >
                    {formatNumber(data.expiringTotal)}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeAlertTab === 'lowStock'}
                  onClick={() => setActiveAlertTab('lowStock')}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-all',
                    activeAlertTab === 'lowStock'
                      ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200'
                      : 'text-slate-600 hover:bg-white/60 hover:text-slate-900',
                  )}
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Dưới ngưỡng</span>
                  <span
                    className={cn(
                      'inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
                      data.lowStockTotal > 0
                        ? 'bg-amber-100 text-amber-700'
                        : 'bg-slate-200/70 text-slate-600',
                    )}
                  >
                    {formatNumber(data.lowStockTotal)}
                  </span>
                </button>
              </div>

              {/* Tab panels */}
              <div role="tabpanel" className="flex flex-1 flex-col">
                {activeAlertTab === 'expiring' ? (
                  data.expiringBatches.length === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
                      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-500">
                        <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <p className="mt-3 text-sm font-medium text-slate-700">
                        Không có lô sắp hết hạn
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Không có lô còn tồn kho nào hết hạn trong {EXPIRING_WINDOW_DAYS} ngày tới.
                      </p>
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {data.expiringBatches.map((batch) => {
                        const expiry = getDashboardExpiryMeta(batch.expiredAt);
                        const isCritical =
                          expiry.daysLeft !== null && expiry.daysLeft <= CRITICAL_EXPIRY_DAYS;

                        return (
                          <li
                            key={batch.id}
                            className="flex items-start justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-slate-50/80"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-xs font-semibold text-slate-900">
                                  {batch.batchNumber}
                                </span>
                                {showBranchColumn && (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                    {batch.branch.code}
                                  </span>
                                )}
                              </div>
                              <p className="truncate text-xs text-slate-600" title={batch.product.name}>
                                {batch.product.name}{' '}
                                <span className="font-mono text-[11px] text-slate-400">
                                  ({batch.product.sku})
                                </span>
                              </p>
                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                <span
                                  className={cn(
                                    'text-[11px] font-medium tabular-nums',
                                    isCritical ? 'text-rose-700' : 'text-amber-700',
                                  )}
                                >
                                  HSD: {formatDateOnly(batch.expiredAt)}
                                </span>
                                <span
                                  className={cn(
                                    'inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset',
                                    expiry.className,
                                  )}
                                >
                                  {expiry.label}
                                </span>
                              </div>
                            </div>

                            <div className="shrink-0 text-right">
                              <p className="text-xs font-semibold text-slate-900 tabular-nums">
                                {formatNumber(batch.quantityAvailable)}
                              </p>
                              <p className="text-[11px] text-slate-400">
                                khả dụng ({batch.product.unit})
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )
                ) : data.lowStockItems.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-500">
                      <PackageOpen className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <p className="mt-3 text-sm font-medium text-slate-700">
                      Tồn kho ở mức an toàn
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Không có sản phẩm nào dưới ngưỡng tồn tối thiểu.
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {data.lowStockItems.map((item) => {
                      const ratio =
                        item.minStockThreshold > 0
                          ? Math.min(100, Math.round((item.totalAvailable / item.minStockThreshold) * 100))
                          : 0;
                      const isOutOfStock = item.totalAvailable <= 0;

                      return (
                        <li
                          key={`${item.branchId}-${item.productId}`}
                          className="space-y-2 px-5 py-3.5 transition-colors hover:bg-slate-50/80"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-xs font-semibold text-slate-900">
                                  {item.sku}
                                </span>
                                {showBranchColumn && (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                    {item.branchCode}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-xs text-slate-600" title={item.name}>
                                {item.name}
                              </p>
                            </div>

                            <div className="shrink-0 text-right tabular-nums">
                              <p className="text-xs font-semibold">
                                <span className={isOutOfStock ? 'text-rose-600' : 'text-amber-600'}>
                                  {formatNumber(item.totalAvailable)}
                                </span>
                                <span className="text-slate-400">
                                  {' '}
                                  / {formatNumber(item.minStockThreshold)}
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-400">{item.unit}</p>
                            </div>
                          </div>

                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={cn(
                                'h-full rounded-full transition-all',
                                isOutOfStock ? 'bg-rose-500' : 'bg-amber-500',
                              )}
                              style={{ width: `${ratio}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </section>

          {/* Quick Actions */}
          {quickActions.length > 0 && (
            <section
              aria-label="Lối tắt nhanh"
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-slate-900">Lối tắt nhanh</h3>
                <p className="text-xs text-slate-500">
                  Điều hướng tới các phân hệ được cấp quyền cho vai trò của bạn
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {quickActions.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 transition-all hover:border-blue-300 hover:bg-blue-50/40"
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-slate-600 shadow-xs ring-1 ring-slate-200 transition-colors group-hover:bg-blue-600 group-hover:text-white group-hover:ring-blue-600">
                        <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900 group-hover:text-blue-700">
                          {item.label}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {QUICK_ACTION_DESCRIPTIONS[item.path] ?? item.subtitle}
                        </p>
                      </div>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-blue-600"
                        aria-hidden="true"
                      />
                    </Link>
                  );
                })}
              </div>
            </section>
          )}
        </>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-500">
            <AlertCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-900">
            Chưa tải được dữ liệu tổng quan
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Vui lòng kiểm tra kết nối và nhấn thử lại.
          </p>
          <button
            type="button"
            onClick={() => void fetchDashboard({ silent: false })}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Thử lại</span>
          </button>
        </div>
      )}
    </div>
  );
}
