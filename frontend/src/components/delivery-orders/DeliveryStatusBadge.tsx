import { cn } from '../../lib/cn';
import { DELIVERY_STATUS_META } from '../../lib/deliveryStatus';
import type { DeliveryStatus } from '../../types';

interface DeliveryStatusBadgeProps {
  status: DeliveryStatus;
  showCode?: boolean;
  className?: string;
}

export function DeliveryStatusBadge({
  status,
  showCode = false,
  className,
}: DeliveryStatusBadgeProps) {
  const meta = DELIVERY_STATUS_META[status];

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap',
        meta.badgeClassName,
        className,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', meta.dotClassName)} aria-hidden="true" />
      <span>{showCode ? `${meta.label} (${meta.shortLabel})` : meta.label}</span>
    </span>
  );
}
