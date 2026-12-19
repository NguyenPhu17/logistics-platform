import { Loader2, Wifi, WifiOff } from 'lucide-react';
import { useRealtime, type RealtimeConnectionStatus } from '../../contexts';
import { cn } from '../../lib/cn';

const STATUS_META: Record<
  RealtimeConnectionStatus,
  { label: string; className: string; dotClassName: string }
> = {
  connected: {
    label: 'Real-time',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    dotClassName: 'bg-emerald-500',
  },
  reconnecting: {
    label: 'Đang kết nối lại',
    className: 'border-amber-200 bg-amber-50 text-amber-700',
    dotClassName: 'bg-amber-500',
  },
  disconnected: {
    label: 'Mất kết nối',
    className: 'border-slate-200 bg-slate-100 text-slate-600',
    dotClassName: 'bg-slate-400',
  },
};

interface RealtimeStatusBadgeProps {
  className?: string;
}

export function RealtimeStatusBadge({ className }: RealtimeStatusBadgeProps) {
  const { connectionStatus } = useRealtime();
  const meta = STATUS_META[connectionStatus];

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap',
        meta.className,
        className,
      )}
      title={`Trạng thái Socket.IO: ${meta.label}`}
    >
      {connectionStatus === 'connected' ? (
        <Wifi className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : connectionStatus === 'reconnecting' ? (
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
      ) : (
        <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{meta.label}</span>
    </span>
  );
}
