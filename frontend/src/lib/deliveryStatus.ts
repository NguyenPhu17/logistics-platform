import type { DeliveryStatus } from '../types';

export interface DeliveryStatusMeta {
  label: string;
  shortLabel: string;
  badgeClassName: string;
  dotClassName: string;
}

export const DELIVERY_STATUS_ORDER: readonly DeliveryStatus[] = [
  'PENDING',
  'PICKING',
  'SHIPPING',
  'DELIVERED',
  'FAILED',
] as const;

export const DELIVERY_STATUS_META: Record<DeliveryStatus, DeliveryStatusMeta> = {
  PENDING: {
    label: 'Chờ xử lý',
    shortLabel: 'PENDING',
    badgeClassName: 'bg-amber-50 text-amber-700 ring-amber-600/20',
    dotClassName: 'bg-amber-500',
  },
  PICKING: {
    label: 'Đang lấy hàng',
    shortLabel: 'PICKING',
    badgeClassName: 'bg-sky-50 text-sky-700 ring-sky-600/20',
    dotClassName: 'bg-sky-500',
  },
  SHIPPING: {
    label: 'Đang giao hàng',
    shortLabel: 'SHIPPING',
    badgeClassName: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
    dotClassName: 'bg-indigo-500',
  },
  DELIVERED: {
    label: 'Giao thành công',
    shortLabel: 'DELIVERED',
    badgeClassName: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
    dotClassName: 'bg-emerald-500',
  },
  FAILED: {
    label: 'Giao thất bại',
    shortLabel: 'FAILED',
    badgeClassName: 'bg-rose-50 text-rose-700 ring-rose-600/20',
    dotClassName: 'bg-rose-500',
  },
};

export const TERMINAL_DELIVERY_STATUSES: ReadonlySet<DeliveryStatus> = new Set([
  'DELIVERED',
  'FAILED',
]);

export interface DeliveryTransitionOption {
  targetStatus: DeliveryStatus;
  buttonLabel: string;
  confirmLabel: string;
  description: string;
  buttonClassName: string;
  confirmClassName: string;
  requiresFailedReason: boolean;
  supportsRestock: boolean;
}

export const DELIVERY_TRANSITIONS: Record<DeliveryStatus, readonly DeliveryTransitionOption[]> = {
  PENDING: [
    {
      targetStatus: 'PICKING',
      buttonLabel: 'Bắt đầu lấy hàng',
      confirmLabel: 'Xác nhận lấy hàng',
      description: 'Đơn sẽ chuyển sang trạng thái Đang lấy hàng (PICKING).',
      buttonClassName:
        'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100 hover:border-sky-300',
      confirmClassName: 'bg-sky-600 text-white hover:bg-sky-700',
      requiresFailedReason: false,
      supportsRestock: false,
    },
    {
      targetStatus: 'FAILED',
      buttonLabel: 'Báo thất bại',
      confirmLabel: 'Xác nhận thất bại',
      description: 'Tồn kho đang giữ chỗ cho đơn này sẽ được giải phóng.',
      buttonClassName:
        'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 hover:border-rose-300',
      confirmClassName: 'bg-rose-600 text-white hover:bg-rose-700',
      requiresFailedReason: true,
      supportsRestock: false,
    },
  ],
  PICKING: [
    {
      targetStatus: 'SHIPPING',
      buttonLabel: 'Xuất kho & Giao hàng',
      confirmLabel: 'Xác nhận xuất kho & giao',
      description: 'Hệ thống sẽ trừ tồn thực tế, giải phóng giữ chỗ và ghi nhận xuất kho.',
      buttonClassName:
        'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 hover:border-indigo-300',
      confirmClassName: 'bg-indigo-600 text-white hover:bg-indigo-700',
      requiresFailedReason: false,
      supportsRestock: false,
    },
    {
      targetStatus: 'FAILED',
      buttonLabel: 'Báo thất bại',
      confirmLabel: 'Xác nhận thất bại',
      description: 'Tồn kho đang giữ chỗ cho đơn này sẽ được giải phóng.',
      buttonClassName:
        'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 hover:border-rose-300',
      confirmClassName: 'bg-rose-600 text-white hover:bg-rose-700',
      requiresFailedReason: true,
      supportsRestock: false,
    },
  ],
  SHIPPING: [
    {
      targetStatus: 'DELIVERED',
      buttonLabel: 'Giao thành công',
      confirmLabel: 'Xác nhận giao thành công',
      description: 'Đơn hàng sẽ được chốt hoàn tất và không thể thay đổi thêm.',
      buttonClassName:
        'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 hover:border-emerald-300',
      confirmClassName: 'bg-emerald-600 text-white hover:bg-emerald-700',
      requiresFailedReason: false,
      supportsRestock: false,
    },
    {
      targetStatus: 'FAILED',
      buttonLabel: 'Giao thất bại',
      confirmLabel: 'Xác nhận giao thất bại',
      description: 'Bạn có thể chọn hoàn hàng về kho hoặc ghi nhận thất thoát.',
      buttonClassName:
        'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 hover:border-rose-300',
      confirmClassName: 'bg-rose-600 text-white hover:bg-rose-700',
      requiresFailedReason: true,
      supportsRestock: true,
    },
  ],
  DELIVERED: [],
  FAILED: [],
};

export function isTerminalDeliveryStatus(status: DeliveryStatus): boolean {
  return TERMINAL_DELIVERY_STATUSES.has(status);
}
