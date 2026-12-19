import type { StockMovementType } from '../../types';

export const NUMBER_FORMATTER = new Intl.NumberFormat('vi-VN');

const DATETIME_FORMATTER = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})/;

export function formatNumber(value: number): string {
  return NUMBER_FORMATTER.format(value);
}

export function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return DATETIME_FORMATTER.format(date);
}

export function formatDateOnly(value: string | null | undefined): string {
  if (!value) {
    return '—';
  }
  const match = DATE_ONLY_REGEX.exec(value);
  if (match) {
    const [, year, month, day] = match;
    return `${day}/${month}/${year}`;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

export function getTodayDateInputValue(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDaysUntilDate(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }
  const match = DATE_ONLY_REGEX.exec(value);
  if (!match) {
    return null;
  }
  const targetUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

export type ExpiryStatus = 'expired' | 'expiring' | 'normal' | 'none';

export interface ExpiryBadgeMeta {
  status: ExpiryStatus;
  label: string;
  className: string;
  daysLeft: number | null;
}

export function getExpiryBadgeMeta(
  expiredAt: string | null | undefined,
  warningDays = 30,
): ExpiryBadgeMeta {
  const daysLeft = getDaysUntilDate(expiredAt);
  if (daysLeft === null) {
    return {
      status: 'none',
      label: '—',
      className: 'bg-slate-100 text-slate-600 ring-slate-500/20',
      daysLeft: null,
    };
  }
  if (daysLeft < 0) {
    return {
      status: 'expired',
      label: `Đã hết hạn (${Math.abs(daysLeft)} ngày)`,
      className: 'bg-rose-50 text-rose-700 ring-rose-600/20',
      daysLeft,
    };
  }
  if (daysLeft === 0) {
    return {
      status: 'expired',
      label: 'Hết hạn hôm nay',
      className: 'bg-rose-50 text-rose-700 ring-rose-600/20',
      daysLeft,
    };
  }
  if (daysLeft <= warningDays) {
    return {
      status: 'expiring',
      label: `Còn ${daysLeft} ngày`,
      className: 'bg-amber-50 text-amber-700 ring-amber-600/20',
      daysLeft,
    };
  }
  return {
    status: 'normal',
    label: 'Còn hạn',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
    daysLeft,
  };
}

export const MOVEMENT_TYPE_META: Record<
  StockMovementType,
  { label: string; badgeClassName: string }
> = {
  IMPORT: {
    label: 'Nhập kho',
    badgeClassName: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  },
  EXPORT: {
    label: 'Xuất kho',
    badgeClassName: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  },
  RETURN: {
    label: 'Hoàn hàng',
    badgeClassName: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  },
  ADJUSTMENT: {
    label: 'Điều chỉnh',
    badgeClassName: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  },
};

export const MOVEMENT_TYPE_OPTIONS: { value: StockMovementType; label: string }[] = [
  { value: 'IMPORT', label: 'Nhập kho' },
  { value: 'EXPORT', label: 'Xuất kho' },
  { value: 'RETURN', label: 'Hoàn hàng' },
  { value: 'ADJUSTMENT', label: 'Điều chỉnh' },
];
