import { AlertCircle, AlertTriangle, ArrowRight, Loader2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { getApiErrorMessage, inventoryApi } from '../../api';
import { cn } from '../../lib/cn';
import type {
  AdjustInventoryResult,
  AuthUser,
  BatchItem,
  BranchItem,
} from '../../types';
import { formatDateOnly, formatNumber } from './inventoryUtils';

interface AdjustStockModalProps {
  open: boolean;
  currentUser: AuthUser | null;
  branches: BranchItem[];
  initialBranchId?: string;
  initialBatch?: BatchItem | null;
  onClose: () => void;
  onSuccess: (result: AdjustInventoryResult) => void;
}

export function AdjustStockModal({
  open,
  currentUser,
  branches,
  initialBranchId,
  initialBatch = null,
  onClose,
  onSuccess,
}: AdjustStockModalProps) {
  const isAdmin = currentUser?.role === 'ADMIN';
  const lockedBranchId = isAdmin ? '' : (currentUser?.branchId ?? '');

  const [branchId, setBranchId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [quantityDelta, setQuantityDelta] = useState('');
  const [note, setNote] = useState('');

  const [batchOptions, setBatchOptions] = useState<BatchItem[]>([]);
  const [isLoadingBatches, setIsLoadingBatches] = useState(false);
  const [batchLoadError, setBatchLoadError] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const effectiveBranchId = isAdmin ? branchId : lockedBranchId;

  useEffect(() => {
    if (!open) {
      return;
    }
    setErrorMessage(null);
    setBatchLoadError(null);
    setBranchId(
      isAdmin
        ? (initialBatch?.branchId || initialBranchId || '')
        : lockedBranchId,
    );
    setBatchId(initialBatch?.id || '');
    setQuantityDelta('');
    setNote('');
  }, [open, isAdmin, lockedBranchId, initialBranchId, initialBatch]);

  useEffect(() => {
    if (!open || initialBatch) {
      if (initialBatch) {
        setBatchOptions([initialBatch]);
      }
      return;
    }

    let cancelled = false;
    setIsLoadingBatches(true);
    setBatchLoadError(null);

    inventoryApi
      .listBatches({
        branchId: effectiveBranchId || undefined,
        page: 1,
        limit: 100,
      })
      .then((response) => {
        if (cancelled) {
          return;
        }
        setBatchOptions(response.data);
        setBatchId((prev) => {
          if (prev && response.data.some((b) => b.id === prev)) {
            return prev;
          }
          return response.data[0]?.id ?? '';
        });
      })
      .catch((error) => {
        if (!cancelled) {
          setBatchLoadError(getApiErrorMessage(error, 'Không thể tải danh sách lô hàng.'));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingBatches(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, initialBatch, effectiveBranchId]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, isSubmitting, onClose]);

  if (!open) {
    return null;
  }

  const selectedBatch =
    initialBatch ?? batchOptions.find((batch) => batch.id === batchId) ?? null;

  const trimmedDelta = quantityDelta.trim();
  const parsedDelta = trimmedDelta === '' ? null : Number(trimmedDelta);
  const isDeltaValidInt = parsedDelta !== null && Number.isInteger(parsedDelta);
  const projectedBalance =
    selectedBatch && isDeltaValidInt ? selectedBatch.quantityOnHand + parsedDelta : null;
  const isNegativeResult = projectedBalance !== null && projectedBalance < 0;
  const isBelowReserved =
    selectedBatch !== null &&
    projectedBalance !== null &&
    projectedBalance >= 0 &&
    projectedBalance < selectedBatch.quantityReserved;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!selectedBatch) {
      setErrorMessage('Vui lòng chọn lô hàng cần điều chỉnh.');
      return;
    }
    if (parsedDelta === null || !Number.isInteger(parsedDelta) || parsedDelta === 0) {
      setErrorMessage('Chênh lệch điều chỉnh phải là số nguyên khác 0.');
      return;
    }
    if (isNegativeResult) {
      setErrorMessage(
        `Không thể điều chỉnh làm tồn thực tế bị âm (dự kiến: ${formatNumber(projectedBalance!)}).`,
      );
      return;
    }
    if (isBelowReserved) {
      setErrorMessage(
        `Tồn sau điều chỉnh (${formatNumber(projectedBalance!)}) không được nhỏ hơn số lượng đang giữ chỗ (${formatNumber(selectedBatch.quantityReserved)}).`,
      );
      return;
    }
    const trimmedNote = note.trim();
    if (!trimmedNote) {
      setErrorMessage('Vui lòng nhập lý do điều chỉnh kiểm kê.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await inventoryApi.adjustStock({
        batchId: selectedBatch.id,
        branchId: isAdmin ? selectedBatch.branchId : lockedBranchId || selectedBatch.branchId,
        quantityDelta: parsedDelta,
        note: trimmedNote,
      });
      onSuccess(result);
      onClose();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Không thể điều chỉnh tồn kho.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
      onClick={() => {
        if (!isSubmitting) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="adjust-stock-modal-title"
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="adjust-stock-modal-title" className="text-base font-semibold text-slate-900">
              Điều chỉnh tồn kho
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Tăng hoặc giảm tồn thực tế sau kiểm kê. Bắt buộc ghi rõ lý do điều chỉnh.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
            aria-label="Đóng cửa sổ"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5" noValidate>
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
              <span className="leading-snug">{errorMessage}</span>
            </div>
          )}

          {!initialBatch && isAdmin && (
            <div>
              <label
                htmlFor="adjust-branch"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Lọc theo chi nhánh
              </label>
              <select
                id="adjust-branch"
                disabled={isSubmitting}
                value={branchId}
                onChange={(event) => {
                  setBranchId(event.target.value);
                  setBatchId('');
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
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

          <div>
            <label
              htmlFor="adjust-batch"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Lô hàng <span className="text-rose-500">*</span>
            </label>
            {initialBatch ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-slate-900">
                    {initialBatch.batchNumber}
                  </span>
                  <span className="text-xs text-slate-500">
                    HSD: {formatDateOnly(initialBatch.expiredAt)}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600">
                  {initialBatch.product.sku} — {initialBatch.product.name} ·{' '}
                  {initialBatch.branch.code}
                </p>
              </div>
            ) : isLoadingBatches ? (
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Đang tải danh sách lô...</span>
              </div>
            ) : batchLoadError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {batchLoadError}
              </div>
            ) : (
              <select
                id="adjust-batch"
                required
                disabled={isSubmitting || batchOptions.length === 0}
                value={batchId}
                onChange={(event) => setBatchId(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              >
                {batchOptions.length === 0 ? (
                  <option value="">Không có lô hàng nào</option>
                ) : (
                  batchOptions.map((batch) => (
                    <option key={batch.id} value={batch.id}>
                      {batch.batchNumber} | {batch.product.sku} | {batch.branch.code} | Tồn:{' '}
                      {formatNumber(batch.quantityOnHand)} (HSD: {formatDateOnly(batch.expiredAt)})
                    </option>
                  ))
                )}
              </select>
            )}
          </div>

          {selectedBatch && (
            <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
              <div>
                <span className="text-slate-500">Tồn thực tế</span>
                <p className="mt-0.5 text-sm font-semibold text-slate-900">
                  {formatNumber(selectedBatch.quantityOnHand)} {selectedBatch.product.unit}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Đang giữ chỗ</span>
                <p className="mt-0.5 text-sm font-semibold text-amber-700">
                  {formatNumber(selectedBatch.quantityReserved)} {selectedBatch.product.unit}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Khả dụng</span>
                <p className="mt-0.5 text-sm font-semibold text-emerald-700">
                  {formatNumber(selectedBatch.quantityAvailable)} {selectedBatch.product.unit}
                </p>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="adjust-delta"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Chênh lệch số lượng (+/-) <span className="text-rose-500">*</span>
            </label>
            <input
              id="adjust-delta"
              type="number"
              required
              step={1}
              disabled={isSubmitting}
              value={quantityDelta}
              onChange={(event) => setQuantityDelta(event.target.value)}
              placeholder="VD: -5 hoặc +10"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
            />
            {selectedBatch && projectedBalance !== null && parsedDelta !== 0 && (
              <div
                className={cn(
                  'mt-2 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs',
                  isNegativeResult || isBelowReserved
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-slate-200 bg-slate-50 text-slate-700',
                )}
              >
                {(isNegativeResult || isBelowReserved) && (
                  <AlertTriangle
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600"
                    aria-hidden="true"
                  />
                )}
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 font-medium">
                    <span>Tồn thực tế dự kiến:</span>
                    <span className="font-mono">
                      {formatNumber(selectedBatch.quantityOnHand)}
                    </span>
                    <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                    <span
                      className={cn(
                        'font-mono font-semibold',
                        isNegativeResult || isBelowReserved
                          ? 'text-rose-700'
                          : 'text-slate-900',
                      )}
                    >
                      {formatNumber(projectedBalance)} {selectedBatch.product.unit}
                    </span>
                  </div>
                  {isNegativeResult && (
                    <p>Cảnh báo: Số tồn sau điều chỉnh bị âm — hệ thống sẽ từ chối thao tác này.</p>
                  )}
                  {isBelowReserved && (
                    <p>
                      Cảnh báo: Số tồn sau điều chỉnh nhỏ hơn số đang giữ chỗ (
                      {formatNumber(selectedBatch.quantityReserved)} {selectedBatch.product.unit}
                      ).
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="adjust-note"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Lý do điều chỉnh <span className="text-rose-500">*</span>
            </label>
            <textarea
              id="adjust-note"
              rows={3}
              required
              maxLength={1000}
              disabled={isSubmitting}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="VD: Kiểm kê định kỳ phát hiện hư hỏng 3 thùng..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={
                isSubmitting ||
                !selectedBatch ||
                isNegativeResult ||
                isBelowReserved ||
                (isLoadingBatches && !initialBatch)
              }
              className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-amber-700 disabled:cursor-not-allowed disabled:bg-amber-400"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>Xác nhận điều chỉnh</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
