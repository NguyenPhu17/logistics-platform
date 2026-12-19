import {
  AlertCircle,
  BarChart3,
  Building2,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { branchesApi, getApiErrorMessage, productsApi, reportsApi } from '../api';
import { RealtimeStatusBadge } from '../components/delivery-orders';
import {
  formatDateTime,
  formatNumber,
  InventoryPagination,
  MOVEMENT_TYPE_OPTIONS,
} from '../components/inventory';
import { ReportStatusBadge } from '../components/reports';
import { useAuth, useRealtime, useToast } from '../contexts';
import { cn } from '../lib/cn';
import { DELIVERY_STATUS_META, DELIVERY_STATUS_ORDER } from '../lib/deliveryStatus';
import {
  REPORT_FORMAT_META,
  REPORT_FORMAT_ORDER,
  REPORT_STATUS_META,
  REPORT_STATUS_ORDER,
  REPORT_TYPE_META,
  REPORT_TYPE_ORDER,
  summarizeReportFilters,
} from '../lib/reports';
import type {
  BranchItem,
  BranchSummary,
  CreateReportPayload,
  DeliveryStatus,
  ProductItem,
  QueryReportsParams,
  ReportFilters,
  ReportFormat,
  ReportJob,
  ReportStatus,
  ReportType,
  StockMovementType,
} from '../types';

type StatusFilter = 'ALL' | ReportStatus;
type TypeFilter = 'ALL' | ReportType;
type FormatFilter = 'ALL' | ReportFormat;

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500';

const LABEL_CLASS = 'mb-1 block text-xs font-medium text-slate-700';

export function ReportsPage() {
  const { user: currentUser } = useAuth();
  const { subscribeReportStatusUpdated } = useRealtime();
  const { showToast } = useToast();

  const isAdmin = currentUser?.role === 'ADMIN';
  const lockedBranchId = isAdmin ? '' : (currentUser?.branchId ?? '');

  // Reference data
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);

  // Create form state
  const [reportType, setReportType] = useState<ReportType>('INVENTORY_SUMMARY');
  const [reportFormat, setReportFormat] = useState<ReportFormat>('XLSX');
  const [formBranchId, setFormBranchId] = useState('');
  const [formProductId, setFormProductId] = useState('');
  const [formFromDate, setFormFromDate] = useState('');
  const [formToDate, setFormToDate] = useState('');
  const [formExpiringDays, setFormExpiringDays] = useState('30');
  const [formLowStockOnly, setFormLowStockOnly] = useState(false);
  const [formInStockOnly, setFormInStockOnly] = useState(false);
  const [formMovementType, setFormMovementType] = useState<'' | StockMovementType>('');
  const [formDeliveryStatus, setFormDeliveryStatus] = useState<'' | DeliveryStatus>('');
  const [formSearch, setFormSearch] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Table state
  const [jobs, setJobs] = useState<ReportJob[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('ALL');

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [downloadingJobId, setDownloadingJobId] = useState<string | null>(null);

  const jobsRef = useRef<ReportJob[]>([]);
  useEffect(() => {
    jobsRef.current = jobs;
  }, [jobs]);

  const branchesById = useMemo(() => {
    const map = new Map<string, BranchSummary>();
    for (const branch of branches) {
      map.set(branch.id, { id: branch.id, code: branch.code, name: branch.name });
    }
    if (currentUser?.branch) {
      map.set(currentUser.branch.id, currentUser.branch);
    }
    return map;
  }, [branches, currentUser?.branch]);

  const productsById = useMemo(() => {
    const map = new Map<string, ProductItem>();
    for (const product of products) {
      map.set(product.id, product);
    }
    return map;
  }, [products]);

  // Load reference data
  useEffect(() => {
    let cancelled = false;
    const loadRef = async () => {
      try {
        const [productsRes, branchesRes] = await Promise.all([
          productsApi.listProducts({ limit: 100 }),
          isAdmin ? branchesApi.listBranches({ limit: 100 }) : Promise.resolve(null),
        ]);
        if (!cancelled) {
          setProducts(productsRes.data);
          if (branchesRes) {
            setBranches(branchesRes.data);
          }
        }
      } catch {
        // Non-blocking reference fetch
      }
    };
    void loadRef();
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  // Fetch report jobs
  const fetchReports = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;
      if (silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage(null);

      const params: QueryReportsParams = {
        page,
        limit,
      };
      if (statusFilter !== 'ALL') {
        params.status = statusFilter;
      }
      if (typeFilter !== 'ALL') {
        params.type = typeFilter;
      }
      if (formatFilter !== 'ALL') {
        params.format = formatFilter;
      }

      try {
        const response = await reportsApi.getReports(params);
        setJobs(response.data);
        setTotal(response.total);
      } catch (error) {
        setErrorMessage(getApiErrorMessage(error, 'Không thể tải danh sách tác vụ báo cáo.'));
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [page, limit, statusFilter, typeFilter, formatFilter],
  );

  useEffect(() => {
    void fetchReports();
  }, [fetchReports]);

  // Real-time status updates
  useEffect(() => {
    return subscribeReportStatusUpdated((event) => {
      const existsInTable = jobsRef.current.some(
        (job) => job.id === event.jobId || job.jobId === event.jobId,
      );

      if (!existsInTable) {
        void fetchReports({ silent: true });
        return;
      }

      setJobs((prev) =>
        prev.map((job) => {
          if (job.id !== event.jobId && job.jobId !== event.jobId) {
            return job;
          }
          const isTerminal = event.status === 'COMPLETED' || event.status === 'FAILED';
          return {
            ...job,
            status: event.status,
            fileName: event.fileName !== undefined ? event.fileName : job.fileName,
            totalRows: event.totalRows !== undefined ? event.totalRows : job.totalRows,
            errorMessage:
              event.errorMessage !== undefined ? event.errorMessage : job.errorMessage,
            startedAt:
              event.status === 'PROCESSING' ? (job.startedAt ?? event.updatedAt) : job.startedAt,
            completedAt: isTerminal ? event.updatedAt : job.completedAt,
            updatedAt: event.updatedAt,
          };
        }),
      );
    });
  }, [subscribeReportStatusUpdated, fetchReports]);

  // Keep sensible default for inStockOnly when toggling report type
  const handleReportTypeChange = (nextType: ReportType) => {
    setReportType(nextType);
    setFormError(null);
    if (nextType === 'EXPIRING_BATCHES') {
      setFormInStockOnly(true);
    } else if (nextType === 'INVENTORY_SUMMARY') {
      setFormInStockOnly(false);
    }
  };

  const handleResetFormFilters = () => {
    setFormBranchId('');
    setFormProductId('');
    setFormFromDate('');
    setFormToDate('');
    setFormExpiringDays('30');
    setFormLowStockOnly(false);
    setFormInStockOnly(reportType === 'EXPIRING_BATCHES');
    setFormMovementType('');
    setFormDeliveryStatus('');
    setFormSearch('');
    setFormError(null);
  };

  const handleResetTableFilters = () => {
    setStatusFilter('ALL');
    setTypeFilter('ALL');
    setFormatFilter('ALL');
    setPage(1);
  };

  const matchesActiveTableFilters = useCallback(
    (job: ReportJob) => {
      if (statusFilter !== 'ALL' && job.status !== statusFilter) {
        return false;
      }
      if (typeFilter !== 'ALL' && job.type !== typeFilter) {
        return false;
      }
      if (formatFilter !== 'ALL' && job.format !== formatFilter) {
        return false;
      }
      return true;
    },
    [statusFilter, typeFilter, formatFilter],
  );

  const handleCreateReport = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setSuccessMessage(null);

    const filters: ReportFilters = {};
    const targetBranchId = isAdmin ? formBranchId : lockedBranchId;
    if (targetBranchId) {
      filters.branchId = targetBranchId;
    }

    const supportsDateRange =
      reportType === 'STOCK_MOVEMENTS' ||
      reportType === 'DELIVERY_ORDERS' ||
      reportType === 'EXPIRING_BATCHES';

    if (supportsDateRange) {
      if (formFromDate && formToDate && formFromDate > formToDate) {
        setFormError('Ngày bắt đầu (Từ ngày) phải nhỏ hơn hoặc bằng ngày kết thúc (Đến ngày).');
        return;
      }
      if (formFromDate) {
        filters.fromDate = formFromDate;
      }
      if (formToDate) {
        filters.toDate = formToDate;
      }
    }

    if (reportType === 'INVENTORY_SUMMARY') {
      if (formProductId) {
        filters.productId = formProductId;
      }
      if (formLowStockOnly) {
        filters.lowStockOnly = true;
      }
      if (formInStockOnly) {
        filters.inStockOnly = true;
      }
      if (formSearch.trim()) {
        filters.search = formSearch.trim();
      }
    } else if (reportType === 'STOCK_MOVEMENTS') {
      if (formProductId) {
        filters.productId = formProductId;
      }
      if (formMovementType) {
        filters.movementType = formMovementType;
      }
    } else if (reportType === 'DELIVERY_ORDERS') {
      if (formDeliveryStatus) {
        filters.status = formDeliveryStatus;
      }
      if (formSearch.trim()) {
        filters.search = formSearch.trim();
      }
    } else if (reportType === 'EXPIRING_BATCHES') {
      if (formProductId) {
        filters.productId = formProductId;
      }
      const trimmedDays = formExpiringDays.trim();
      if (trimmedDays !== '') {
        const parsedDays = Number(trimmedDays);
        if (!Number.isInteger(parsedDays) || parsedDays < 0 || parsedDays > 3650) {
          setFormError('Số ngày sắp hết hạn phải là số nguyên từ 0 đến 3650.');
          return;
        }
        filters.expiringWithinDays = parsedDays;
      }
      filters.inStockOnly = formInStockOnly;
    }

    const payload: CreateReportPayload = {
      type: reportType,
      format: reportFormat,
      filters,
    };

    setIsSubmitting(true);
    try {
      const createdJob = await reportsApi.createReport(payload);
      const typeLabel = REPORT_TYPE_META[createdJob.type].label;

      showToast({
        type: 'info',
        title: `Đã tiếp nhận yêu cầu báo cáo (202 Accepted)`,
        description: `${typeLabel} · ${createdJob.format} · Job #${createdJob.id.slice(0, 8)}`,
      });
      setSuccessMessage(
        `Đã tạo tác vụ xuất báo cáo "${typeLabel}" (${createdJob.format}) — mã #${createdJob.id.slice(0, 8)}. Hệ thống đang xử lý nền và sẽ tự cập nhật khi hoàn tất.`,
      );

      if (page === 1 && matchesActiveTableFilters(createdJob)) {
        setJobs((prev) => {
          const withoutDup = prev.filter((item) => item.id !== createdJob.id);
          return [createdJob, ...withoutDup].slice(0, limit);
        });
        setTotal((prev) => prev + 1);
      } else {
        setPage(1);
        void fetchReports({ silent: true });
      }
    } catch (error) {
      setFormError(getApiErrorMessage(error, 'Không thể khởi tạo yêu cầu xuất báo cáo.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDownload = async (job: ReportJob) => {
    if (job.status !== 'COMPLETED' || downloadingJobId) {
      return;
    }

    setDownloadingJobId(job.id);
    setErrorMessage(null);
    try {
      const resolvedFileName = await reportsApi.downloadReport(job.id, job.fileName);
      showToast({
        type: 'success',
        title: 'Đã tải xuống báo cáo',
        description: resolvedFileName,
      });
    } catch (error) {
      const message = getApiErrorMessage(error, 'Không thể tải xuống file báo cáo.');
      setErrorMessage(message);
      showToast({
        type: 'error',
        title: 'Tải báo cáo thất bại',
        description: message,
      });
    } finally {
      setDownloadingJobId(null);
    }
  };

  const hasActiveTableFilters =
    statusFilter !== 'ALL' || typeFilter !== 'ALL' || formatFilter !== 'ALL';

  const currentTypeMeta = REPORT_TYPE_META[reportType];
  const tableColSpan = isAdmin ? 8 : 7;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-inset ring-blue-600/15">
            <BarChart3 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              Báo cáo &amp; Xuất dữ liệu
            </h1>
            <p className="mt-0.5 text-sm text-slate-600">
              Khởi tạo báo cáo Excel / PDF xử lý nền qua RabbitMQ và theo dõi tiến trình real-time.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <RealtimeStatusBadge />
          <button
            type="button"
            onClick={() => void fetchReports({ silent: true })}
            disabled={isLoading || isRefreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={cn('h-4 w-4', isRefreshing && 'animate-spin')}
              aria-hidden="true"
            />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {/* Create report form */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-col gap-1 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Tạo yêu cầu xuất báo cáo</h2>
            <p className="mt-0.5 text-xs text-slate-500">{currentTypeMeta.description}</p>
          </div>
          <button
            type="button"
            onClick={handleResetFormFilters}
            className="inline-flex items-center gap-1.5 self-start rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 sm:self-auto"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Đặt lại bộ lọc</span>
          </button>
        </div>

        <form onSubmit={handleCreateReport} className="mt-4 space-y-4">
          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="flex-1">{formError}</span>
              <button
                type="button"
                onClick={() => setFormError(null)}
                className="text-rose-500 hover:text-rose-700"
                aria-label="Đóng lỗi"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Primary selectors: Type, Format, Branch */}
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label htmlFor="report-type" className={LABEL_CLASS}>
                Loại báo cáo
              </label>
              <select
                id="report-type"
                value={reportType}
                onChange={(event) => handleReportTypeChange(event.target.value as ReportType)}
                className={INPUT_CLASS}
              >
                {REPORT_TYPE_ORDER.map((type) => (
                  <option key={type} value={type}>
                    {REPORT_TYPE_META[type].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className={LABEL_CLASS}>Định dạng xuất</span>
              <div className="grid grid-cols-2 gap-2">
                {REPORT_FORMAT_ORDER.map((fmt) => {
                  const isActive = reportFormat === fmt;
                  const meta = REPORT_FORMAT_META[fmt];
                  const Icon = fmt === 'XLSX' ? FileSpreadsheet : FileText;
                  return (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setReportFormat(fmt)}
                      aria-pressed={isActive}
                      className={cn(
                        'inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors',
                        isActive
                          ? fmt === 'XLSX'
                            ? 'border-emerald-500 bg-emerald-50 text-emerald-700 ring-1 ring-emerald-500/30'
                            : 'border-rose-500 bg-rose-50 text-rose-700 ring-1 ring-rose-500/30'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="report-branch" className={LABEL_CLASS}>
                Chi nhánh
              </label>
              {isAdmin ? (
                <select
                  id="report-branch"
                  value={formBranchId}
                  onChange={(event) => setFormBranchId(event.target.value)}
                  className={INPUT_CLASS}
                >
                  <option value="">Tất cả chi nhánh</option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.code} — {branch.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="flex h-[38px] items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">
                  <Building2 className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                  <span className="truncate font-medium">
                    {currentUser?.branch
                      ? `${currentUser.branch.code} — ${currentUser.branch.name}`
                      : 'Chi nhánh của bạn'}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Dynamic filters per report type */}
          <div className="grid gap-4 rounded-lg border border-slate-100 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-4">
            {reportType === 'INVENTORY_SUMMARY' && (
              <>
                <div>
                  <label htmlFor="report-product" className={LABEL_CLASS}>
                    Sản phẩm
                  </label>
                  <select
                    id="report-product"
                    value={formProductId}
                    onChange={(event) => setFormProductId(event.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="">Tất cả sản phẩm</option>
                    {products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.sku} — {product.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2 lg:col-span-1">
                  <label htmlFor="report-search" className={LABEL_CLASS}>
                    Từ khóa (SKU / tên SP)
                  </label>
                  <input
                    id="report-search"
                    type="text"
                    maxLength={120}
                    value={formSearch}
                    onChange={(event) => setFormSearch(event.target.value)}
                    placeholder="VD: SKU-001, sữa..."
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="flex items-end pb-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={formLowStockOnly}
                      onChange={(event) => setFormLowStockOnly(event.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>Chỉ sản phẩm tồn thấp</span>
                  </label>
                </div>

                <div className="flex items-end pb-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={formInStockOnly}
                      onChange={(event) => setFormInStockOnly(event.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>Chỉ hiển thị còn tồn (&gt; 0)</span>
                  </label>
                </div>
              </>
            )}

            {reportType === 'STOCK_MOVEMENTS' && (
              <>
                <div>
                  <label htmlFor="report-product" className={LABEL_CLASS}>
                    Sản phẩm
                  </label>
                  <select
                    id="report-product"
                    value={formProductId}
                    onChange={(event) => setFormProductId(event.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="">Tất cả sản phẩm</option>
                    {products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.sku} — {product.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="report-movement-type" className={LABEL_CLASS}>
                    Loại biến động
                  </label>
                  <select
                    id="report-movement-type"
                    value={formMovementType}
                    onChange={(event) =>
                      setFormMovementType(event.target.value as '' | StockMovementType)
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="">Tất cả loại</option>
                    {MOVEMENT_TYPE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="report-from-date" className={LABEL_CLASS}>
                    Từ ngày
                  </label>
                  <input
                    id="report-from-date"
                    type="date"
                    value={formFromDate}
                    onChange={(event) => setFormFromDate(event.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label htmlFor="report-to-date" className={LABEL_CLASS}>
                    Đến ngày
                  </label>
                  <input
                    id="report-to-date"
                    type="date"
                    value={formToDate}
                    onChange={(event) => setFormToDate(event.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              </>
            )}

            {reportType === 'DELIVERY_ORDERS' && (
              <>
                <div>
                  <label htmlFor="report-order-status" className={LABEL_CLASS}>
                    Trạng thái đơn
                  </label>
                  <select
                    id="report-order-status"
                    value={formDeliveryStatus}
                    onChange={(event) =>
                      setFormDeliveryStatus(event.target.value as '' | DeliveryStatus)
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="">Tất cả trạng thái</option>
                    {DELIVERY_STATUS_ORDER.map((status) => (
                      <option key={status} value={status}>
                        {DELIVERY_STATUS_META[status].label} ({status})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="report-search" className={LABEL_CLASS}>
                    Từ khóa (mã đơn / người nhận / SĐT)
                  </label>
                  <input
                    id="report-search"
                    type="text"
                    maxLength={120}
                    value={formSearch}
                    onChange={(event) => setFormSearch(event.target.value)}
                    placeholder="VD: DO-2026..."
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label htmlFor="report-from-date" className={LABEL_CLASS}>
                    Từ ngày
                  </label>
                  <input
                    id="report-from-date"
                    type="date"
                    value={formFromDate}
                    onChange={(event) => setFormFromDate(event.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label htmlFor="report-to-date" className={LABEL_CLASS}>
                    Đến ngày
                  </label>
                  <input
                    id="report-to-date"
                    type="date"
                    value={formToDate}
                    onChange={(event) => setFormToDate(event.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              </>
            )}

            {reportType === 'EXPIRING_BATCHES' && (
              <>
                <div>
                  <label htmlFor="report-product" className={LABEL_CLASS}>
                    Sản phẩm
                  </label>
                  <select
                    id="report-product"
                    value={formProductId}
                    onChange={(event) => setFormProductId(event.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="">Tất cả sản phẩm</option>
                    {products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.sku} — {product.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="report-expiring-days" className={LABEL_CLASS}>
                    Hết hạn trong (ngày tới)
                  </label>
                  <input
                    id="report-expiring-days"
                    type="number"
                    min={0}
                    max={3650}
                    step={1}
                    value={formExpiringDays}
                    onChange={(event) => setFormExpiringDays(event.target.value)}
                    placeholder="30"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label htmlFor="report-from-date" className={LABEL_CLASS}>
                    HSD từ ngày
                  </label>
                  <input
                    id="report-from-date"
                    type="date"
                    value={formFromDate}
                    onChange={(event) => setFormFromDate(event.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label htmlFor="report-to-date" className={LABEL_CLASS}>
                    HSD đến ngày
                  </label>
                  <input
                    id="report-to-date"
                    type="date"
                    value={formToDate}
                    onChange={(event) => setFormToDate(event.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={formInStockOnly}
                      onChange={(event) => setFormInStockOnly(event.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>Chỉ lấy các lô còn tồn kho (&gt; 0)</span>
                  </label>
                </div>
              </>
            )}
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-slate-500">
              Yêu cầu được đưa vào hàng đợi RabbitMQ và trả về HTTP{' '}
              <span className="font-mono font-medium text-slate-700">202 Accepted</span> ngay lập
              tức.
            </p>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{isSubmitting ? 'Đang gửi yêu cầu...' : 'Xuất báo cáo'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Banners */}
      {successMessage && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <span className="flex-1">{successMessage}</span>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="text-emerald-600 hover:text-emerald-800"
            aria-label="Đóng thông báo"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
          <span className="flex-1">{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-rose-500 hover:text-rose-700"
            aria-label="Đóng thông báo lỗi"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Jobs table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        {/* Table filter bar */}
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Danh sách tác vụ báo cáo</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {isAdmin
                ? 'Hiển thị tất cả tác vụ báo cáo trong hệ thống.'
                : 'Hiển thị các tác vụ báo cáo do bạn yêu cầu.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Lọc theo trạng thái"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value as StatusFilter);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="ALL">Tất cả trạng thái</option>
              {REPORT_STATUS_ORDER.map((status) => (
                <option key={status} value={status}>
                  {REPORT_STATUS_META[status].label} ({status})
                </option>
              ))}
            </select>

            <select
              aria-label="Lọc theo loại báo cáo"
              value={typeFilter}
              onChange={(event) => {
                setTypeFilter(event.target.value as TypeFilter);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="ALL">Tất cả loại báo cáo</option>
              {REPORT_TYPE_ORDER.map((type) => (
                <option key={type} value={type}>
                  {REPORT_TYPE_META[type].label}
                </option>
              ))}
            </select>

            <select
              aria-label="Lọc theo định dạng"
              value={formatFilter}
              onChange={(event) => {
                setFormatFilter(event.target.value as FormatFilter);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="ALL">Tất cả định dạng</option>
              {REPORT_FORMAT_ORDER.map((format) => (
                <option key={format} value={format}>
                  {REPORT_FORMAT_META[format].label}
                </option>
              ))}
            </select>

            {hasActiveTableFilters && (
              <button
                type="button"
                onClick={handleResetTableFilters}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Xóa lọc</span>
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Loại báo cáo
                </th>
                <th scope="col" className="px-4 py-3">
                  Định dạng
                </th>
                <th scope="col" className="px-4 py-3">
                  Bộ lọc
                </th>
                {isAdmin && (
                  <th scope="col" className="px-4 py-3">
                    Người yêu cầu
                  </th>
                )}
                <th scope="col" className="px-4 py-3">
                  Trạng thái
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Số dòng
                </th>
                <th scope="col" className="px-4 py-3">
                  Thời gian
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Thao tác
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200 bg-white">
              {isLoading ? (
                <tr>
                  <td colSpan={tableColSpan} className="px-4 py-12 text-center text-slate-500">
                    <div className="inline-flex items-center gap-2 text-sm">
                      <Loader2 className="h-4 w-4 animate-spin text-blue-600" aria-hidden="true" />
                      <span>Đang tải danh sách báo cáo...</span>
                    </div>
                  </td>
                </tr>
              ) : jobs.length === 0 ? (
                <tr>
                  <td colSpan={tableColSpan} className="px-4 py-12 text-center">
                    <BarChart3
                      className="mx-auto h-8 w-8 text-slate-300"
                      aria-hidden="true"
                    />
                    <p className="mt-2 text-sm font-medium text-slate-700">
                      Chưa có tác vụ báo cáo nào
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {hasActiveTableFilters
                        ? 'Hãy thử điều chỉnh hoặc xóa bộ lọc để xem các tác vụ khác.'
                        : 'Chọn loại báo cáo ở biểu mẫu phía trên và nhấn "Xuất báo cáo" để bắt đầu.'}
                    </p>
                  </td>
                </tr>
              ) : (
                jobs.map((job) => {
                  const typeMeta = REPORT_TYPE_META[job.type];
                  const formatMeta = REPORT_FORMAT_META[job.format];
                  const filterTags = summarizeReportFilters(job.filters, branchesById, productsById);
                  const isDownloading = downloadingJobId === job.id;
                  const canDownload = job.status === 'COMPLETED';

                  return (
                    <tr key={job.id} className="align-top transition-colors hover:bg-slate-50/70">
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-slate-900">{typeMeta.label}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                          #{job.id.slice(0, 8)}
                        </div>
                        {job.fileName && (
                          <div
                            className="mt-1 max-w-[220px] truncate text-xs text-slate-500"
                            title={job.fileName}
                          >
                            {job.fileName}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset whitespace-nowrap',
                            formatMeta.badgeClassName,
                          )}
                        >
                          {job.format === 'XLSX' ? (
                            <FileSpreadsheet className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <FileText className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span>{job.format}</span>
                        </span>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex max-w-[260px] flex-wrap gap-1">
                          {filterTags.map((tag, idx) => (
                            <span
                              key={`${job.id}-tag-${idx}`}
                              className="inline-flex items-center rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      </td>

                      {isAdmin && (
                        <td className="px-4 py-3.5">
                          <div className="text-xs font-medium text-slate-900">
                            {job.requester?.fullName ?? '—'}
                          </div>
                          {job.requester?.email && (
                            <div className="text-[11px] text-slate-500">{job.requester.email}</div>
                          )}
                        </td>
                      )}

                      <td className="px-4 py-3.5">
                        <ReportStatusBadge status={job.status} />
                        {job.status === 'FAILED' && job.errorMessage && (
                          <p
                            className="mt-1.5 max-w-[240px] break-words rounded-md border border-rose-100 bg-rose-50 px-2 py-1 text-[11px] text-rose-700"
                            title={job.errorMessage}
                          >
                            {job.errorMessage}
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-right tabular-nums text-slate-700">
                        {job.totalRows !== null ? formatNumber(job.totalRows) : '—'}
                      </td>

                      <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                        <div>
                          <span className="text-slate-400">Tạo: </span>
                          {formatDateTime(job.createdAt)}
                        </div>
                        {job.completedAt && (
                          <div className="mt-0.5">
                            <span className="text-slate-400">Xong: </span>
                            {formatDateTime(job.completedAt)}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => void handleDownload(job)}
                          disabled={!canDownload || isDownloading}
                          title={
                            canDownload
                              ? 'Tải file báo cáo'
                              : `Chỉ tải được khi báo cáo ở trạng thái COMPLETED (hiện tại: ${job.status})`
                          }
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap',
                            canDownload
                              ? 'border-blue-200 bg-blue-50 text-blue-700 hover:border-blue-300 hover:bg-blue-100'
                              : 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400',
                          )}
                        >
                          {isDownloading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{isDownloading ? 'Đang tải...' : 'Tải xuống'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <InventoryPagination
          page={page}
          limit={limit}
          total={total}
          isLoading={isLoading}
          onPageChange={setPage}
          onLimitChange={(nextLimit) => {
            setLimit(nextLimit);
            setPage(1);
          }}
        />
      </section>
    </div>
  );
}
