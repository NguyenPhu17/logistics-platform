import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  Building2,
  CheckCircle2,
  Eye,
  History,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { branchesApi, getApiErrorMessage, inventoryApi, productsApi } from '../api';
import {
  AdjustStockModal,
  BatchDetailModal,
  ExportStockModal,
  formatDateOnly,
  formatDateTime,
  formatNumber,
  getExpiryBadgeMeta,
  ImportStockModal,
  InventoryPagination,
  MOVEMENT_TYPE_META,
  MOVEMENT_TYPE_OPTIONS,
} from '../components/inventory';
import { useAuth } from '../contexts';
import { cn } from '../lib/cn';
import type {
  AdjustInventoryResult,
  BatchItem,
  BranchItem,
  ExportInventoryResult,
  ImportInventoryResult,
  InventorySummaryItem,
  ProductItem,
  StockMovementItem,
  StockMovementType,
} from '../types';

type InventoryTab = 'summary' | 'batches' | 'movements';

const EXPIRING_OPTIONS = [
  { value: '', label: 'Tất cả hạn dùng' },
  { value: '7', label: 'Hết hạn trong ≤ 7 ngày' },
  { value: '15', label: 'Hết hạn trong ≤ 15 ngày' },
  { value: '30', label: 'Hết hạn trong ≤ 30 ngày' },
  { value: '60', label: 'Hết hạn trong ≤ 60 ngày' },
] as const;

export function InventoryPage() {
  const { user: currentUser } = useAuth();
  const isAdmin = currentUser?.role === 'ADMIN';
  const canWrite =
    currentUser?.role === 'ADMIN' || currentUser?.role === 'WAREHOUSE_MANAGER';
  const lockedBranchId = isAdmin ? '' : (currentUser?.branchId ?? '');

  const [activeTab, setActiveTab] = useState<InventoryTab>('summary');
  const [refreshVersion, setRefreshVersion] = useState(0);

  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);

  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [summaryItems, setSummaryItems] = useState<InventorySummaryItem[]>([]);
  const [summaryTotal, setSummaryTotal] = useState(0);
  const [summaryPage, setSummaryPage] = useState(1);
  const [summaryLimit, setSummaryLimit] = useState(20);
  const [summaryBranchId, setSummaryBranchId] = useState('');
  const [summarySearchInput, setSummarySearchInput] = useState('');
  const [summarySearch, setSummarySearch] = useState('');
  const [summaryLowStockOnly, setSummaryLowStockOnly] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryRefreshing, setSummaryRefreshing] = useState(false);

  const [batchItems, setBatchItems] = useState<BatchItem[]>([]);
  const [batchTotal, setBatchTotal] = useState(0);
  const [batchPage, setBatchPage] = useState(1);
  const [batchLimit, setBatchLimit] = useState(20);
  const [batchBranchId, setBatchBranchId] = useState('');
  const [batchProductId, setBatchProductId] = useState('');
  const [batchSearchInput, setBatchSearchInput] = useState('');
  const [batchSearch, setBatchSearch] = useState('');
  const [batchInStockOnly, setBatchInStockOnly] = useState(false);
  const [batchExpiringDays, setBatchExpiringDays] = useState('');
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchRefreshing, setBatchRefreshing] = useState(false);

  const [movementItems, setMovementItems] = useState<StockMovementItem[]>([]);
  const [movementTotal, setMovementTotal] = useState(0);
  const [movementPage, setMovementPage] = useState(1);
  const [movementLimit, setMovementLimit] = useState(20);
  const [movementBranchId, setMovementBranchId] = useState('');
  const [movementProductId, setMovementProductId] = useState('');
  const [movementBatchFilter, setMovementBatchFilter] = useState<{
    id: string;
    batchNumber: string;
  } | null>(null);
  const [movementType, setMovementType] = useState<'' | StockMovementType>('');
  const [movementFromDate, setMovementFromDate] = useState('');
  const [movementToDate, setMovementToDate] = useState('');
  const [movementLoading, setMovementLoading] = useState(false);
  const [movementRefreshing, setMovementRefreshing] = useState(false);

  const [importModalState, setImportModalState] = useState<{
    open: boolean;
    branchId?: string;
    productId?: string;
  }>({ open: false });

  const [exportModalState, setExportModalState] = useState<{
    open: boolean;
    mode: 'FEFO' | 'BATCH';
    branchId?: string;
    productId?: string;
    batch?: BatchItem | null;
  }>({ open: false, mode: 'FEFO' });

  const [adjustModalState, setAdjustModalState] = useState<{
    open: boolean;
    branchId?: string;
    batch?: BatchItem | null;
  }>({ open: false });

  const [detailBatchId, setDetailBatchId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const loadCatalogs = async () => {
      try {
        const requests: [Promise<ProductItem[]>, Promise<BranchItem[]>] = [
          productsApi.listProducts({ page: 1, limit: 100 }).then((r) => r.data),
          isAdmin
            ? branchesApi.listBranches({ page: 1, limit: 100 }).then((r) => r.data)
            : Promise.resolve([]),
        ];
        const [loadedProducts, loadedBranches] = await Promise.all(requests);
        if (!cancelled) {
          setProducts(loadedProducts);
          setBranches(loadedBranches);
        }
      } catch {
        // Non-blocking: main tables will display explicit errors if API fails.
      }
    };

    void loadCatalogs();
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = summarySearchInput.trim();
      setSummarySearch((prev) => {
        if (prev !== next) {
          setSummaryPage(1);
        }
        return next;
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [summarySearchInput]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = batchSearchInput.trim();
      setBatchSearch((prev) => {
        if (prev !== next) {
          setBatchPage(1);
        }
        return next;
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [batchSearchInput]);

  const effectiveSummaryBranchId = isAdmin ? summaryBranchId : lockedBranchId;
  const effectiveBatchBranchId = isAdmin ? batchBranchId : lockedBranchId;
  const effectiveMovementBranchId = isAdmin ? movementBranchId : lockedBranchId;

  const fetchSummary = useCallback(
    async (options?: { silent?: boolean }) => {
      if (options?.silent) {
        setSummaryRefreshing(true);
      } else {
        setSummaryLoading(true);
      }
      setErrorMessage(null);
      try {
        const response = await inventoryApi.getSummary({
          page: summaryPage,
          limit: summaryLimit,
          branchId: effectiveSummaryBranchId || undefined,
          search: summarySearch || undefined,
          lowStockOnly: summaryLowStockOnly ? true : undefined,
        });
        setSummaryItems(response.data);
        setSummaryTotal(response.total);
      } catch (error) {
        setErrorMessage(getApiErrorMessage(error, 'Không thể tải tổng quan tồn kho.'));
      } finally {
        setSummaryLoading(false);
        setSummaryRefreshing(false);
      }
    },
    [summaryPage, summaryLimit, effectiveSummaryBranchId, summarySearch, summaryLowStockOnly],
  );

  const fetchBatches = useCallback(
    async (options?: { silent?: boolean }) => {
      if (options?.silent) {
        setBatchRefreshing(true);
      } else {
        setBatchLoading(true);
      }
      setErrorMessage(null);
      try {
        const response = await inventoryApi.listBatches({
          page: batchPage,
          limit: batchLimit,
          branchId: effectiveBatchBranchId || undefined,
          productId: batchProductId || undefined,
          search: batchSearch || undefined,
          inStockOnly: batchInStockOnly ? true : undefined,
          expiringWithinDays:
            batchExpiringDays !== '' ? Number(batchExpiringDays) : undefined,
        });
        setBatchItems(response.data);
        setBatchTotal(response.total);
      } catch (error) {
        setErrorMessage(getApiErrorMessage(error, 'Không thể tải danh sách lô hàng.'));
      } finally {
        setBatchLoading(false);
        setBatchRefreshing(false);
      }
    },
    [
      batchPage,
      batchLimit,
      effectiveBatchBranchId,
      batchProductId,
      batchSearch,
      batchInStockOnly,
      batchExpiringDays,
    ],
  );

  const fetchMovements = useCallback(
    async (options?: { silent?: boolean }) => {
      if (movementFromDate && movementToDate && movementFromDate > movementToDate) {
        setErrorMessage('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
        return;
      }
      if (options?.silent) {
        setMovementRefreshing(true);
      } else {
        setMovementLoading(true);
      }
      setErrorMessage(null);
      try {
        const response = await inventoryApi.listMovements({
          page: movementPage,
          limit: movementLimit,
          branchId: effectiveMovementBranchId || undefined,
          productId: movementProductId || undefined,
          batchId: movementBatchFilter?.id || undefined,
          type: movementType || undefined,
          fromDate: movementFromDate || undefined,
          toDate: movementToDate || undefined,
        });
        setMovementItems(response.data);
        setMovementTotal(response.total);
      } catch (error) {
        setErrorMessage(getApiErrorMessage(error, 'Không thể tải lịch sử biến động tồn kho.'));
      } finally {
        setMovementLoading(false);
        setMovementRefreshing(false);
      }
    },
    [
      movementPage,
      movementLimit,
      effectiveMovementBranchId,
      movementProductId,
      movementBatchFilter,
      movementType,
      movementFromDate,
      movementToDate,
    ],
  );

  useEffect(() => {
    if (activeTab === 'summary') {
      void fetchSummary({ silent: refreshVersion > 0 });
    }
  }, [activeTab, fetchSummary, refreshVersion]);

  useEffect(() => {
    if (activeTab === 'batches') {
      void fetchBatches({ silent: refreshVersion > 0 });
    }
  }, [activeTab, fetchBatches, refreshVersion]);

  useEffect(() => {
    if (activeTab === 'movements') {
      void fetchMovements({ silent: refreshVersion > 0 });
    }
  }, [activeTab, fetchMovements, refreshVersion]);

  const handleRefreshCurrentTab = () => {
    if (activeTab === 'summary') {
      void fetchSummary({ silent: true });
    } else if (activeTab === 'batches') {
      void fetchBatches({ silent: true });
    } else {
      void fetchMovements({ silent: true });
    }
  };

  const handleImportSuccess = (result: ImportInventoryResult) => {
    const actionLabel = result.created ? 'Đã tạo lô mới' : 'Đã cộng dồn vào lô có sẵn';
    setSuccessMessage(
      `${actionLabel} ${result.batch.batchNumber} (+${formatNumber(result.movement.quantityDelta)} ${result.batch.product.unit}) tại ${result.batch.branch.code}. Tồn hiện tại: ${formatNumber(result.batch.quantityOnHand)} ${result.batch.product.unit}.`,
    );
    setRefreshVersion((prev) => prev + 1);
  };

  const handleExportSuccess = (result: ExportInventoryResult) => {
    const modeLabel = result.mode === 'FEFO' ? 'tự động FEFO' : 'theo lô cụ thể';
    setSuccessMessage(
      `Đã xuất kho thành công ${formatNumber(result.totalExported)} đơn vị (${modeLabel}, ${result.allocations.length} lô).`,
    );
    setRefreshVersion((prev) => prev + 1);
  };

  const handleAdjustSuccess = (result: AdjustInventoryResult) => {
    const deltaText =
      result.movement.quantityDelta > 0
        ? `+${formatNumber(result.movement.quantityDelta)}`
        : formatNumber(result.movement.quantityDelta);
    setSuccessMessage(
      `Đã điều chỉnh lô ${result.batch.batchNumber} (${deltaText} ${result.batch.product.unit}). Tồn thực tế: ${formatNumber(result.movement.balanceBefore)} → ${formatNumber(result.movement.balanceAfter)}.`,
    );
    setRefreshVersion((prev) => prev + 1);
  };

  const handleViewBatchesFromSummary = (item: InventorySummaryItem) => {
    if (isAdmin) {
      setBatchBranchId(item.branchId);
    }
    setBatchProductId(item.productId);
    setBatchSearchInput('');
    setBatchSearch('');
    setBatchInStockOnly(false);
    setBatchExpiringDays('');
    setBatchPage(1);
    setActiveTab('batches');
  };

  const handleViewMovementsForBatch = (batch: BatchItem) => {
    if (isAdmin) {
      setMovementBranchId(batch.branchId);
    }
    setMovementProductId(batch.productId);
    setMovementBatchFilter({ id: batch.id, batchNumber: batch.batchNumber });
    setMovementType('');
    setMovementFromDate('');
    setMovementToDate('');
    setMovementPage(1);
    setActiveTab('movements');
  };

  const handleResetSummaryFilters = () => {
    if (isAdmin) {
      setSummaryBranchId('');
    }
    setSummarySearchInput('');
    setSummarySearch('');
    setSummaryLowStockOnly(false);
    setSummaryPage(1);
  };

  const handleResetBatchFilters = () => {
    if (isAdmin) {
      setBatchBranchId('');
    }
    setBatchProductId('');
    setBatchSearchInput('');
    setBatchSearch('');
    setBatchInStockOnly(false);
    setBatchExpiringDays('');
    setBatchPage(1);
  };

  const handleResetMovementFilters = () => {
    if (isAdmin) {
      setMovementBranchId('');
    }
    setMovementProductId('');
    setMovementBatchFilter(null);
    setMovementType('');
    setMovementFromDate('');
    setMovementToDate('');
    setMovementPage(1);
    setErrorMessage(null);
  };

  const isAnyRefreshing = summaryRefreshing || batchRefreshing || movementRefreshing;
  const isCurrentTabLoading =
    activeTab === 'summary'
      ? summaryLoading
      : activeTab === 'batches'
        ? batchLoading
        : movementLoading;

  const hasSummaryFilters = Boolean(
    (isAdmin && summaryBranchId) || summarySearchInput.trim() || summaryLowStockOnly,
  );
  const hasBatchFilters = Boolean(
    (isAdmin && batchBranchId) ||
      batchProductId ||
      batchSearchInput.trim() ||
      batchInStockOnly ||
      batchExpiringDays,
  );
  const hasMovementFilters = Boolean(
    (isAdmin && movementBranchId) ||
      movementProductId ||
      movementBatchFilter ||
      movementType ||
      movementFromDate ||
      movementToDate,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          {!isAdmin && currentUser?.branch && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800">
              <Building2 className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
              <span>
                Chi nhánh: {currentUser.branch.code} — {currentUser.branch.name}
              </span>
            </span>
          )}
          {isAdmin && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600">
              <Building2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>Phạm vi: Toàn hệ thống</span>
            </span>
          )}
          {!canWrite && (
            <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-600">
              Chế độ chỉ đọc
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRefreshCurrentTab}
            disabled={isCurrentTabLoading || isAnyRefreshing}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw
              className={cn('h-4 w-4 text-slate-500', isAnyRefreshing && 'animate-spin')}
              aria-hidden="true"
            />
            <span>Làm mới</span>
          </button>

          {canWrite && (
            <>
              <button
                type="button"
                onClick={() =>
                  setImportModalState({
                    open: true,
                    branchId: isAdmin ? summaryBranchId || batchBranchId || undefined : undefined,
                  })
                }
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-emerald-700"
              >
                <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />
                <span>Nhập kho</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setExportModalState({
                    open: true,
                    mode: 'FEFO',
                    branchId: isAdmin ? summaryBranchId || batchBranchId || undefined : undefined,
                  })
                }
                className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-3.5 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-rose-700"
              >
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                <span>Xuất kho</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setAdjustModalState({
                    open: true,
                    branchId: isAdmin ? batchBranchId || summaryBranchId || undefined : undefined,
                  })
                }
                className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm font-medium text-amber-800 shadow-xs transition-colors hover:bg-amber-100"
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                <span>Điều chỉnh</span>
              </button>
            </>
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
            aria-label="Ẩn thông báo"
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
            aria-label="Ẩn thông báo lỗi"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="border-b border-slate-200">
        <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Tab quản lý tồn kho">
          <button
            type="button"
            onClick={() => setActiveTab('summary')}
            className={cn(
              'inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors',
              activeTab === 'summary'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700',
            )}
          >
            <Boxes className="h-4 w-4" aria-hidden="true" />
            <span>Tổng quan tồn kho</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('batches')}
            className={cn(
              'inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors',
              activeTab === 'batches'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700',
            )}
          >
            <Layers className="h-4 w-4" aria-hidden="true" />
            <span>Danh sách lô hàng</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('movements')}
            className={cn(
              'inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors',
              activeTab === 'movements'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700',
            )}
          >
            <History className="h-4 w-4" aria-hidden="true" />
            <span>Lịch sử biến động</span>
          </button>
        </nav>
      </div>

      {activeTab === 'summary' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={summarySearchInput}
                onChange={(event) => setSummarySearchInput(event.target.value)}
                placeholder="Tìm theo mã SKU hoặc tên sản phẩm..."
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            {isAdmin && (
              <select
                value={summaryBranchId}
                onChange={(event) => {
                  setSummaryBranchId(event.target.value);
                  setSummaryPage(1);
                }}
                aria-label="Lọc theo chi nhánh"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="">Tất cả chi nhánh</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.code} — {branch.name}
                  </option>
                ))}
              </select>
            )}

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700 select-none hover:bg-slate-100">
              <input
                type="checkbox"
                checked={summaryLowStockOnly}
                onChange={(event) => {
                  setSummaryLowStockOnly(event.target.checked);
                  setSummaryPage(1);
                }}
                className="h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
              />
              <span>Chỉ xem sắp hết hàng</span>
            </label>

            {hasSummaryFilters && (
              <button
                type="button"
                onClick={handleResetSummaryFilters}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Xóa lọc</span>
              </button>
            )}
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Sản phẩm</th>
                    <th className="px-4 py-3">Chi nhánh</th>
                    <th className="px-4 py-3 text-right">Tồn thực tế</th>
                    <th className="px-4 py-3 text-right">Giữ chỗ</th>
                    <th className="px-4 py-3 text-right">Khả dụng</th>
                    <th className="px-4 py-3 text-right">Ngưỡng tối thiểu</th>
                    <th className="px-4 py-3 text-center">Lô còn hàng</th>
                    <th className="px-4 py-3">Hạn dùng gần nhất</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summaryLoading ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-14 text-center">
                        <div className="inline-flex items-center gap-2 text-sm text-slate-500">
                          <Loader2 className="h-5 w-5 animate-spin text-blue-600" aria-hidden="true" />
                          <span>Đang tải tổng quan tồn kho...</span>
                        </div>
                      </td>
                    </tr>
                  ) : summaryItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="px-4 py-14 text-center text-sm text-slate-500"
                      >
                        Không tìm thấy dữ liệu tồn kho phù hợp với bộ lọc hiện tại.
                      </td>
                    </tr>
                  ) : (
                    summaryItems.map((item) => {
                      const expiryMeta = getExpiryBadgeMeta(item.nearestExpiredAt, 30);
                      const hasExpiryWarning =
                        expiryMeta.status === 'expired' || expiryMeta.status === 'expiring';

                      return (
                        <tr
                          key={`${item.branchId}-${item.productId}`}
                          className={cn(
                            'transition-colors hover:bg-slate-50/80',
                            item.isLowStock && 'bg-amber-50/30',
                          )}
                        >
                          <td className="px-4 py-3">
                            <div className="flex flex-col gap-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-xs font-semibold text-slate-900">
                                  {item.sku}
                                </span>
                                {item.isLowStock && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 ring-1 ring-inset ring-rose-600/20">
                                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                    Sắp hết
                                  </span>
                                )}
                              </div>
                              <span className="font-medium text-slate-800">{item.name}</span>
                              <span className="text-xs text-slate-500">ĐVT: {item.unit}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col">
                              <span className="font-mono text-xs font-semibold text-slate-700">
                                {item.branchCode}
                              </span>
                              <span className="text-xs text-slate-500">{item.branchName}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-slate-900">
                            {formatNumber(item.totalOnHand)}
                          </td>
                          <td className="px-4 py-3 text-right text-amber-700">
                            {formatNumber(item.totalReserved)}
                          </td>
                          <td
                            className={cn(
                              'px-4 py-3 text-right font-semibold',
                              item.isLowStock ? 'text-rose-700' : 'text-emerald-700',
                            )}
                          >
                            {formatNumber(item.totalAvailable)}
                          </td>
                          <td className="px-4 py-3 text-right text-slate-600">
                            {formatNumber(item.minStockThreshold)}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <span className="inline-flex min-w-[28px] items-center justify-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                              {formatNumber(item.activeBatchCount)}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col items-start gap-1">
                              <span className="text-sm text-slate-800">
                                {formatDateOnly(item.nearestExpiredAt)}
                              </span>
                              {hasExpiryWarning && (
                                <span
                                  className={cn(
                                    'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset',
                                    expiryMeta.className,
                                  )}
                                >
                                  {expiryMeta.label}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleViewBatchesFromSummary(item)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                              >
                                <Layers className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                                <span>Xem lô</span>
                              </button>

                              {canWrite && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setImportModalState({
                                        open: true,
                                        branchId: item.branchId,
                                        productId: item.productId,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100"
                                  >
                                    <span>Nhập</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={item.totalAvailable <= 0}
                                    onClick={() =>
                                      setExportModalState({
                                        open: true,
                                        mode: 'FEFO',
                                        branchId: item.branchId,
                                        productId: item.productId,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400"
                                  >
                                    <span>Xuất FEFO</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <InventoryPagination
              page={summaryPage}
              limit={summaryLimit}
              total={summaryTotal}
              isLoading={summaryLoading}
              onPageChange={setSummaryPage}
              onLimitChange={(nextLimit) => {
                setSummaryLimit(nextLimit);
                setSummaryPage(1);
              }}
            />
          </div>
        </div>
      )}

      {activeTab === 'batches' && (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs md:grid-cols-2 xl:grid-cols-12">
            <div className="relative md:col-span-2 xl:col-span-3">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={batchSearchInput}
                onChange={(event) => setBatchSearchInput(event.target.value)}
                placeholder="Tìm số lô, SKU, tên SP..."
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            {isAdmin && (
              <div className="xl:col-span-2">
                <select
                  value={batchBranchId}
                  onChange={(event) => {
                    setBatchBranchId(event.target.value);
                    setBatchPage(1);
                  }}
                  aria-label="Lọc theo chi nhánh"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                >
                  <option value="">Tất cả chi nhánh</option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.code} — {branch.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={isAdmin ? 'xl:col-span-2' : 'xl:col-span-3'}>
              <select
                value={batchProductId}
                onChange={(event) => {
                  setBatchProductId(event.target.value);
                  setBatchPage(1);
                }}
                aria-label="Lọc theo sản phẩm"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="">Tất cả sản phẩm</option>
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.sku} — {product.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="xl:col-span-2">
              <select
                value={batchExpiringDays}
                onChange={(event) => {
                  setBatchExpiringDays(event.target.value);
                  setBatchPage(1);
                }}
                aria-label="Lọc hạn sử dụng"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                {EXPIRING_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 xl:col-span-3 xl:justify-end">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700 select-none hover:bg-slate-100">
                <input
                  type="checkbox"
                  checked={batchInStockOnly}
                  onChange={(event) => {
                    setBatchInStockOnly(event.target.checked);
                    setBatchPage(1);
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>Chỉ lô còn tồn</span>
              </label>

              {hasBatchFilters && (
                <button
                  type="button"
                  onClick={handleResetBatchFilters}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>Xóa</span>
                </button>
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Số lô</th>
                    <th className="px-4 py-3">Sản phẩm</th>
                    <th className="px-4 py-3">Chi nhánh</th>
                    <th className="px-4 py-3">Ngày nhập</th>
                    <th className="px-4 py-3">Hạn sử dụng</th>
                    <th className="px-4 py-3 text-right">Tồn thực tế</th>
                    <th className="px-4 py-3 text-right">Giữ chỗ</th>
                    <th className="px-4 py-3 text-right">Khả dụng</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {batchLoading ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-14 text-center">
                        <div className="inline-flex items-center gap-2 text-sm text-slate-500">
                          <Loader2 className="h-5 w-5 animate-spin text-blue-600" aria-hidden="true" />
                          <span>Đang tải danh sách lô hàng...</span>
                        </div>
                      </td>
                    </tr>
                  ) : batchItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="px-4 py-14 text-center text-sm text-slate-500"
                      >
                        Không tìm thấy lô hàng nào phù hợp với bộ lọc hiện tại.
                      </td>
                    </tr>
                  ) : (
                    batchItems.map((batch) => {
                      const expiryMeta = getExpiryBadgeMeta(batch.expiredAt, 30);

                      return (
                        <tr
                          key={batch.id}
                          className="transition-colors hover:bg-slate-50/80"
                        >
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => setDetailBatchId(batch.id)}
                              className="font-mono text-xs font-semibold text-blue-700 hover:underline"
                            >
                              {batch.batchNumber}
                            </button>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col">
                              <span className="font-mono text-xs font-semibold text-slate-800">
                                {batch.product.sku}
                              </span>
                              <span className="text-sm text-slate-700">{batch.product.name}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col">
                              <span className="font-mono text-xs font-semibold text-slate-700">
                                {batch.branch.code}
                              </span>
                              <span className="text-xs text-slate-500">{batch.branch.name}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {formatDateTime(batch.importedAt)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col items-start gap-1">
                              <span className="text-sm font-medium text-slate-900">
                                {formatDateOnly(batch.expiredAt)}
                              </span>
                              <span
                                className={cn(
                                  'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset',
                                  expiryMeta.className,
                                )}
                              >
                                {expiryMeta.label}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-slate-900">
                            {formatNumber(batch.quantityOnHand)}{' '}
                            <span className="text-xs font-normal text-slate-400">
                              {batch.product.unit}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right text-amber-700">
                            {formatNumber(batch.quantityReserved)}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                            {formatNumber(batch.quantityAvailable)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setDetailBatchId(batch.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                                title="Xem chi tiết lô"
                              >
                                <Eye className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                                <span>Chi tiết</span>
                              </button>

                              {canWrite && (
                                <>
                                  <button
                                    type="button"
                                    disabled={batch.quantityAvailable <= 0}
                                    onClick={() =>
                                      setExportModalState({
                                        open: true,
                                        mode: 'BATCH',
                                        branchId: batch.branchId,
                                        batch,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400"
                                  >
                                    <span>Xuất lô</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setAdjustModalState({
                                        open: true,
                                        branchId: batch.branchId,
                                        batch,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-100"
                                  >
                                    <span>Điều chỉnh</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <InventoryPagination
              page={batchPage}
              limit={batchLimit}
              total={batchTotal}
              isLoading={batchLoading}
              onPageChange={setBatchPage}
              onLimitChange={(nextLimit) => {
                setBatchLimit(nextLimit);
                setBatchPage(1);
              }}
            />
          </div>
        </div>
      )}

      {activeTab === 'movements' && (
        <div className="space-y-4">
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
              {isAdmin && (
                <select
                  value={movementBranchId}
                  onChange={(event) => {
                    setMovementBranchId(event.target.value);
                    setMovementPage(1);
                  }}
                  aria-label="Lọc theo chi nhánh"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                >
                  <option value="">Tất cả chi nhánh</option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.code} — {branch.name}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={movementProductId}
                onChange={(event) => {
                  setMovementProductId(event.target.value);
                  setMovementPage(1);
                }}
                aria-label="Lọc theo sản phẩm"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="">Tất cả sản phẩm</option>
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.sku} — {product.name}
                  </option>
                ))}
              </select>

              <select
                value={movementType}
                onChange={(event) => {
                  setMovementType(event.target.value as '' | StockMovementType);
                  setMovementPage(1);
                }}
                aria-label="Lọc theo loại biến động"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="">Tất cả loại giao dịch</option>
                {MOVEMENT_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>

              <input
                type="date"
                value={movementFromDate}
                max={movementToDate || undefined}
                onChange={(event) => {
                  setMovementFromDate(event.target.value);
                  setMovementPage(1);
                }}
                aria-label="Từ ngày"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />

              <input
                type="date"
                value={movementToDate}
                min={movementFromDate || undefined}
                onChange={(event) => {
                  setMovementToDate(event.target.value);
                  setMovementPage(1);
                }}
                aria-label="Đến ngày"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            {(movementBatchFilter || hasMovementFilters) && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  {movementBatchFilter && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-medium text-blue-800">
                      <span>
                        Đang lọc theo lô:{' '}
                        <span className="font-mono font-semibold">
                          {movementBatchFilter.batchNumber}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setMovementBatchFilter(null);
                          setMovementPage(1);
                        }}
                        className="rounded-full p-0.5 text-blue-600 transition-colors hover:bg-blue-100"
                        aria-label="Bỏ lọc theo lô"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </span>
                  )}
                </div>

                {hasMovementFilters && (
                  <button
                    type="button"
                    onClick={handleResetMovementFilters}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Xóa tất cả bộ lọc</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Thời gian</th>
                    <th className="px-4 py-3">Loại</th>
                    <th className="px-4 py-3">Chi nhánh</th>
                    <th className="px-4 py-3">Sản phẩm</th>
                    <th className="px-4 py-3">Số lô</th>
                    <th className="px-4 py-3 text-right">Biến động</th>
                    <th className="px-4 py-3 text-right">Tồn trước → sau</th>
                    <th className="px-4 py-3">Người thực hiện</th>
                    <th className="px-4 py-3">Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {movementLoading ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-14 text-center">
                        <div className="inline-flex items-center gap-2 text-sm text-slate-500">
                          <Loader2 className="h-5 w-5 animate-spin text-blue-600" aria-hidden="true" />
                          <span>Đang tải lịch sử biến động...</span>
                        </div>
                      </td>
                    </tr>
                  ) : movementItems.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-14 text-center text-sm text-slate-500">
                        Chưa có bản ghi biến động tồn kho nào phù hợp với bộ lọc.
                      </td>
                    </tr>
                  ) : (
                    movementItems.map((movement) => {
                      const typeMeta = MOVEMENT_TYPE_META[movement.type];
                      const isPositive = movement.quantityDelta > 0;

                      return (
                        <tr
                          key={movement.id}
                          className="transition-colors hover:bg-slate-50/80"
                        >
                          <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-600">
                            {formatDateTime(movement.createdAt)}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={cn(
                                'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap',
                                typeMeta.badgeClassName,
                              )}
                            >
                              {typeMeta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col">
                              <span className="font-mono text-xs font-semibold text-slate-700">
                                {movement.branch.code}
                              </span>
                              <span className="text-xs text-slate-500">
                                {movement.branch.name}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col">
                              <span className="font-mono text-xs font-semibold text-slate-800">
                                {movement.product.sku}
                              </span>
                              <span className="text-xs text-slate-600">
                                {movement.product.name}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => setDetailBatchId(movement.batchId)}
                              className="font-mono text-xs font-semibold text-blue-700 hover:underline"
                            >
                              {movement.batch.batchNumber}
                            </button>
                          </td>
                          <td
                            className={cn(
                              'px-4 py-3 text-right font-mono text-sm font-semibold whitespace-nowrap',
                              isPositive ? 'text-emerald-700' : 'text-rose-600',
                            )}
                          >
                            {isPositive
                              ? `+${formatNumber(movement.quantityDelta)}`
                              : formatNumber(movement.quantityDelta)}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-600">
                              <span>{formatNumber(movement.balanceBefore)}</span>
                              <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                              <span className="font-semibold text-slate-900">
                                {formatNumber(movement.balanceAfter)}
                              </span>
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col">
                              <span className="text-xs font-medium text-slate-800">
                                {movement.creator.fullName}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {movement.creator.email}
                              </span>
                            </div>
                          </td>
                          <td className="max-w-[220px] px-4 py-3 text-xs text-slate-600">
                            {movement.note ? (
                              <span className="line-clamp-2" title={movement.note}>
                                {movement.note}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <InventoryPagination
              page={movementPage}
              limit={movementLimit}
              total={movementTotal}
              isLoading={movementLoading}
              onPageChange={setMovementPage}
              onLimitChange={(nextLimit) => {
                setMovementLimit(nextLimit);
                setMovementPage(1);
              }}
            />
          </div>
        </div>
      )}

      <ImportStockModal
        open={importModalState.open}
        currentUser={currentUser}
        branches={branches}
        products={products}
        initialBranchId={importModalState.branchId}
        initialProductId={importModalState.productId}
        onClose={() => setImportModalState({ open: false })}
        onSuccess={handleImportSuccess}
      />

      <ExportStockModal
        open={exportModalState.open}
        currentUser={currentUser}
        branches={branches}
        products={products}
        initialMode={exportModalState.mode}
        initialBranchId={exportModalState.branchId}
        initialProductId={exportModalState.productId}
        initialBatch={exportModalState.batch ?? null}
        onClose={() => setExportModalState({ open: false, mode: 'FEFO' })}
        onSuccess={handleExportSuccess}
      />

      <AdjustStockModal
        open={adjustModalState.open}
        currentUser={currentUser}
        branches={branches}
        initialBranchId={adjustModalState.branchId}
        initialBatch={adjustModalState.batch ?? null}
        onClose={() => setAdjustModalState({ open: false })}
        onSuccess={handleAdjustSuccess}
      />

      <BatchDetailModal
        batchId={detailBatchId}
        canWrite={canWrite}
        onClose={() => setDetailBatchId(null)}
        onViewMovements={handleViewMovementsForBatch}
        onExportBatch={(batch) =>
          setExportModalState({
            open: true,
            mode: 'BATCH',
            branchId: batch.branchId,
            batch,
          })
        }
        onAdjustBatch={(batch) =>
          setAdjustModalState({
            open: true,
            branchId: batch.branchId,
            batch,
          })
        }
      />
    </div>
  );
}
