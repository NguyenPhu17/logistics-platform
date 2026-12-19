import {
  AlertCircle,
  ArrowUpRight,
  History,
  Loader2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { getApiErrorMessage, inventoryApi } from '../../api';
import { cn } from '../../lib/cn';
import type { BatchItem } from '../../types';
import {
  formatDateOnly,
  formatDateTime,
  formatNumber,
  getExpiryBadgeMeta,
} from './inventoryUtils';

interface BatchDetailModalProps {
  batchId: string | null;
  canWrite: boolean;
  onClose: () => void;
  onViewMovements: (batch: BatchItem) => void;
  onExportBatch: (batch: BatchItem) => void;
  onAdjustBatch: (batch: BatchItem) => void;
}

export function BatchDetailModal({
  batchId,
  canWrite,
  onClose,
  onViewMovements,
  onExportBatch,
  onAdjustBatch,
}: BatchDetailModalProps) {
  const [batch, setBatch] = useState<BatchItem | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!batchId) {
      setBatch(null);
      setErrorMessage(null);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setErrorMessage(null);

    inventoryApi
      .getBatch(batchId)
      .then((data) => {
        if (!cancelled) {
          setBatch(data);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setErrorMessage(getApiErrorMessage(error, 'Không thể tải thông tin chi tiết lô hàng.'));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [batchId]);

  useEffect(() => {
    if (!batchId) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [batchId, onClose]);

  if (!batchId) {
    return null;
  }

  const expiryMeta = batch ? getExpiryBadgeMeta(batch.expiredAt) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-end bg-slate-950/40 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-detail-title"
        className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="batch-detail-title" className="text-base font-semibold text-slate-900">
              Chi tiết lô hàng
            </h2>
            {batch && (
              <p className="mt-0.5 font-mono text-xs text-slate-500">{batch.batchNumber}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-sm text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" aria-hidden="true" />
              <span>Đang tải chi tiết lô hàng...</span>
            </div>
          ) : errorMessage ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : batch ? (
            <div className="space-y-5">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-sm font-semibold text-slate-900">
                      {batch.batchNumber}
                    </p>
                    <p className="mt-1 text-sm font-medium text-slate-800">
                      {batch.product.name}
                    </p>
                    <p className="text-xs text-slate-500">
                      SKU: <span className="font-mono">{batch.product.sku}</span> · Đơn vị:{' '}
                      {batch.product.unit}
                    </p>
                  </div>
                  {expiryMeta && (
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset',
                        expiryMeta.className,
                      )}
                    >
                      {expiryMeta.label}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="text-xs text-slate-500">Tồn thực tế</p>
                  <p className="mt-1 text-lg font-semibold text-slate-900">
                    {formatNumber(batch.quantityOnHand)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="text-xs text-slate-500">Đang giữ chỗ</p>
                  <p className="mt-1 text-lg font-semibold text-amber-700">
                    {formatNumber(batch.quantityReserved)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="text-xs text-slate-500">Khả dụng</p>
                  <p className="mt-1 text-lg font-semibold text-emerald-700">
                    {formatNumber(batch.quantityAvailable)}
                  </p>
                </div>
              </div>

              <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
                <div className="flex items-center justify-between px-4 py-3">
                  <dt className="text-slate-500">Chi nhánh</dt>
                  <dd className="font-medium text-slate-900">
                    {batch.branch.code} — {batch.branch.name}
                  </dd>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <dt className="text-slate-500">Số lượng nhập ban đầu</dt>
                  <dd className="font-medium text-slate-900">
                    {formatNumber(batch.initialQuantity)} {batch.product.unit}
                  </dd>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <dt className="text-slate-500">Ngày nhập kho</dt>
                  <dd className="text-slate-800">{formatDateTime(batch.importedAt)}</dd>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <dt className="text-slate-500">Ngày sản xuất</dt>
                  <dd className="text-slate-800">{formatDateOnly(batch.manufacturedAt)}</dd>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <dt className="text-slate-500">Hạn sử dụng</dt>
                  <dd className="font-medium text-slate-900">
                    {formatDateOnly(batch.expiredAt)}
                  </dd>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <dt className="text-slate-500">Phiên bản bản ghi (version)</dt>
                  <dd className="font-mono text-xs font-semibold text-slate-700">
                    v{batch.version}
                  </dd>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <dt className="text-slate-500">Cập nhật lần cuối</dt>
                  <dd className="text-xs text-slate-600">{formatDateTime(batch.updatedAt)}</dd>
                </div>
              </dl>

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onViewMovements(batch);
                  }}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <History className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  <span>Xem lịch sử biến động lô này</span>
                </button>

                {canWrite && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={batch.quantityAvailable <= 0}
                      onClick={() => {
                        onClose();
                        onExportBatch(batch);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2.5 text-sm font-medium text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                    >
                      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                      <span>Xuất theo lô</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onAdjustBatch(batch);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2.5 text-sm font-medium text-white transition-colors hover:bg-amber-700"
                    >
                      <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                      <span>Điều chỉnh tồn</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
