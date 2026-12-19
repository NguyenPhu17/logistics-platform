import { CheckCircle2, Clock, Loader2, XCircle } from 'lucide-react';
import { cn } from '../../lib/cn';
import { REPORT_STATUS_META } from '../../lib/reports';
import type { ReportStatus } from '../../types';

interface ReportStatusBadgeProps {
  status: ReportStatus;
  className?: string;
}

export function ReportStatusBadge({ status, className }: ReportStatusBadgeProps) {
  const meta = REPORT_STATUS_META[status];

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap',
        meta.badgeClassName,
        className,
      )}
    >
      {status === 'PENDING' && <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />}
      {status === 'PROCESSING' && (
        <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
      )}
      {status === 'COMPLETED' && (
        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
      )}
      {status === 'FAILED' && <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />}
      <span>{meta.label}</span>
    </span>
  );
}
