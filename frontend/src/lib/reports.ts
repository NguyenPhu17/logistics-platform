import { formatDateOnly, MOVEMENT_TYPE_META } from '../components/inventory/inventoryUtils';
import type {
  BranchSummary,
  ProductItem,
  ReportFilters,
  ReportFormat,
  ReportStatus,
  ReportType,
} from '../types';
import { DELIVERY_STATUS_META } from './deliveryStatus';

export interface ReportTypeMeta {
  value: ReportType;
  label: string;
  description: string;
}

export const REPORT_TYPE_ORDER: readonly ReportType[] = [
  'INVENTORY_SUMMARY',
  'STOCK_MOVEMENTS',
  'DELIVERY_ORDERS',
  'EXPIRING_BATCHES',
] as const;

export const REPORT_TYPE_META: Record<ReportType, ReportTypeMeta> = {
  INVENTORY_SUMMARY: {
    value: 'INVENTORY_SUMMARY',
    label: 'Tổng hợp tồn kho',
    description: 'Tồn thực tế, đang giữ chỗ, khả dụng và cảnh báo dưới ngưỡng tối thiểu.',
  },
  STOCK_MOVEMENTS: {
    value: 'STOCK_MOVEMENTS',
    label: 'Sổ cái biến động',
    description: 'Lịch sử nhập, xuất, hoàn hàng và điều chỉnh kiểm kê theo từng lô.',
  },
  DELIVERY_ORDERS: {
    value: 'DELIVERY_ORDERS',
    label: 'Đơn giao hàng',
    description: 'Danh sách đơn giao hàng theo trạng thái, người phụ trách và thời gian.',
  },
  EXPIRING_BATCHES: {
    value: 'EXPIRING_BATCHES',
    label: 'Lô sắp hết hạn',
    description: 'Theo dõi các lô hàng gần hoặc đã hết hạn sử dụng theo thứ tự FEFO.',
  },
};

export const REPORT_FORMAT_ORDER: readonly ReportFormat[] = ['XLSX', 'PDF'] as const;

export const REPORT_FORMAT_META: Record<
  ReportFormat,
  { value: ReportFormat; label: string; extension: string; badgeClassName: string }
> = {
  XLSX: {
    value: 'XLSX',
    label: 'Excel (.xlsx)',
    extension: '.xlsx',
    badgeClassName: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  },
  PDF: {
    value: 'PDF',
    label: 'PDF (.pdf)',
    extension: '.pdf',
    badgeClassName: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  },
};

export const REPORT_STATUS_ORDER: readonly ReportStatus[] = [
  'PENDING',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
] as const;

export const REPORT_STATUS_META: Record<
  ReportStatus,
  { value: ReportStatus; label: string; badgeClassName: string; dotClassName: string }
> = {
  PENDING: {
    value: 'PENDING',
    label: 'Đang chờ',
    badgeClassName: 'bg-amber-50 text-amber-700 ring-amber-600/20',
    dotClassName: 'bg-amber-500',
  },
  PROCESSING: {
    value: 'PROCESSING',
    label: 'Đang xử lý',
    badgeClassName: 'bg-sky-50 text-sky-700 ring-sky-600/20',
    dotClassName: 'bg-sky-500',
  },
  COMPLETED: {
    value: 'COMPLETED',
    label: 'Hoàn tất',
    badgeClassName: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
    dotClassName: 'bg-emerald-500',
  },
  FAILED: {
    value: 'FAILED',
    label: 'Thất bại',
    badgeClassName: 'bg-rose-50 text-rose-700 ring-rose-600/20',
    dotClassName: 'bg-rose-500',
  },
};

export function summarizeReportFilters(
  filters: ReportFilters | null | undefined,
  branchesById: Map<string, BranchSummary>,
  productsById: Map<string, ProductItem>,
): string[] {
  if (!filters) {
    return ['Toàn bộ dữ liệu'];
  }

  const tags: string[] = [];

  if (filters.branchId) {
    const branch = branchesById.get(filters.branchId);
    tags.push(branch ? `CN: ${branch.code}` : `CN: ${filters.branchId.slice(0, 8)}`);
  } else {
    tags.push('Tất cả chi nhánh');
  }

  if (filters.productId) {
    const product = productsById.get(filters.productId);
    tags.push(product ? `SP: ${product.sku}` : `SP: ${filters.productId.slice(0, 8)}`);
  }

  if (filters.fromDate || filters.toDate) {
    const fromLabel = filters.fromDate ? formatDateOnly(filters.fromDate) : '...';
    const toLabel = filters.toDate ? formatDateOnly(filters.toDate) : '...';
    tags.push(`${fromLabel} → ${toLabel}`);
  }

  if (filters.expiringWithinDays !== undefined) {
    tags.push(`HSD ≤ ${filters.expiringWithinDays} ngày`);
  }

  if (filters.lowStockOnly) {
    tags.push('Tồn kho thấp');
  }

  if (filters.inStockOnly === true) {
    tags.push('Chỉ lô còn tồn');
  } else if (filters.inStockOnly === false) {
    tags.push('Bao gồm lô hết tồn');
  }

  const movementType = filters.movementType ?? filters.type;
  if (movementType) {
    tags.push(MOVEMENT_TYPE_META[movementType]?.label ?? movementType);
  }

  if (filters.status) {
    tags.push(`Đơn: ${DELIVERY_STATUS_META[filters.status]?.label ?? filters.status}`);
  }

  if (filters.search) {
    tags.push(`Từ khóa: "${filters.search}"`);
  }

  return tags;
}
