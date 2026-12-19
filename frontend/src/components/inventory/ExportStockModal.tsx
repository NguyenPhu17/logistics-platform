import { AlertCircle, ArrowRight, CheckCircle2, Info, Loader2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { getApiErrorMessage, inventoryApi } from '../../api';
import { cn } from '../../lib/cn';
import type {
  AuthUser,
  BatchItem,
  BranchItem,
  ExportInventoryResult,
  ProductItem,
} from '../../types';
import { formatDateOnly, formatNumber } from './inventoryUtils';

type ExportMode = 'FEFO' | 'BATCH';

interface ExportStockModalProps {
  open: boolean;
  currentUser: AuthUser | null;
  branches: BranchItem[];
  products: ProductItem[];
  initialMode?: ExportMode;
  initialBranchId?: string;
  initialProductId?: string;
  initialBatch?: BatchItem | null;
  onClose: () => void;
  onSuccess: (result: ExportInventoryResult) => void;
}

export function ExportStockModal({
  open,
  currentUser,
  branches,
  products,
  initialMode = 'FEFO',
  initialBranchId,
  initialProductId,
  initialBatch = null,
  onClose,
  onSuccess,
}: ExportStockModalProps) {
  const isAdmin = currentUser?.role === 'ADMIN';
  const lockedBranchId = isAdmin ? '' : (currentUser?.branchId ?? '');

  const [mode, setMode] = useState<ExportMode>('FEFO');
  const [branchId, setBranchId] = useState('');
  const [productId, setProductId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');

  const [availableBatches, setAvailableBatches] = useState<BatchItem[]>([]);
  const [isLoadingBatches, setIsLoadingBatches] = useState(false);
  const [batchLoadError, setBatchLoadError] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<ExportInventoryResult | null>(null);

  const effectiveBranchId = isAdmin ? branchId : lockedBranchId;

  useEffect(() => {
    if (!open) {
      return;
    }
    setErrorMessage(null);
    setBatchLoadError(null);
    setResult(null);

    const nextMode = initialBatch ? 'BATCH' : initialMode;
    setMode(nextMode);
    setBranchId(
      isAdmin
        ? (initialBatch?.branchId || initialBranchId || branches[0]?.id || '')
        : lockedBranchId,
    );
    setProductId(initialBatch?.productId || initialProductId || products[0]?.id || '');
    setBatchId(initialBatch?.id || '');
    setQuantity('');
    setNote('');
  }, [open, isAdmin, lockedBranchId, initialMode, initialBranchId, initialProductId, initialBatch]);

  useEffect(() => {
    if (!open || mode !== 'BATCH' || !effectiveBranchId || result) {
      return;
    }

    let cancelled = false;
    setIsLoadingBatches(true);
    setBatchLoadError(null);

    inventoryApi
      .listBatches({
        branchId: effectiveBranchId,
        inStockOnly: true,
        page: 1,
        limit: 100,
      })
      .then((response) => {
        if (cancelled) {
          return;
        }
        let items = response.data.filter((b) => b.quantityAvailable > 0);
        if (initialBatch && initialBatch.branchId === effectiveBranchId) {
          const exists = items.some((b) => b.id === initialBatch.id);
          if (!exists) {
            items = [initialBatch, ...items];
          }
        }
        setAvailableBatches(items);
        setBatchId((prev) => {
          if (prev && items.some((b) => b.id === prev)) {
            return prev;
          }
          return items[0]?.id ?? '';
        });
      })
      .catch((error) => {
        if (!cancelled) {
          setBatchLoadError(getApiErrorMessage(error, 'Không thể tải danh sách lô khả dụng.'));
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
  }, [open, mode, effectiveBranchId, initialBatch, result]);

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
    availableBatches.find((b) => b.id === batchId) ??
    (initialBatch && initialBatch.id === batchId ? initialBatch : null);
  const selectedProduct = products.find((p) => p.id === productId);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!effectiveBranchId) {
      setErrorMessage('Vui lòng chọn chi nhánh xuất kho.');
      return;
    }

    const parsedQuantity = Number(quantity);
    if (!quantity.trim() || !Number.isInteger(parsedQuantity) || parsedQuantity < 1) {
      setErrorMessage('Số lượng xuất phải là số nguyên dương (> 0).');
      return;
    }

    if (mode === 'FEFO') {
      if (!productId) {
        setErrorMessage('Vui lòng chọn sản phẩm cần xuất.');
        return;
      }
    } else {
      if (!batchId) {
        setErrorMessage('Vui lòng chọn lô hàng cần xuất.');
        return;
      }
      if (selectedBatch && parsedQuantity > selectedBatch.quantityAvailable) {
        setErrorMessage(
          `Số lượng xuất (${formatNumber(parsedQuantity)}) vượt quá tồn khả dụng của lô (${formatNumber(selectedBatch.quantityAvailable)}).`,
        );
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const trimmedNote = note.trim();
      const exportResult = await inventoryApi.exportStock(
        mode === 'FEFO'
          ? {
              branchId: effectiveBranchId,
              productId,
              quantity: parsedQuantity,
              ...(trimmedNote ? { note: trimmedNote } : {}),
            }
          : {
              branchId: effectiveBranchId,
              batchId,
              quantity: parsedQuantity,
              ...(trimmedNote ? { note: trimmedNote } : {}),
            },
      );
      setResult(exportResult);
      onSuccess(exportResult);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Không thể xuất kho. Vui lòng thử lại.'));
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
        aria-labelledby="export-stock-modal-title"
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="export-stock-modal-title" className="text-base font-semibold text-slate-900">
              {result ? 'Kết quả xuất kho' : 'Xuất kho'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {result
                ? 'Tồn kho đã được trừ an toàn và ghi nhận vào sổ cái biến động.'
                : 'Chọn tự động phân bổ FEFO (hạn gần trước) hoặc xuất trực tiếp từ 1 lô cụ thể.'}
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

        {result ? (
          <div className="space-y-4 px-6 py-5">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
              <div>
                <p className="font-semibold">
                  Xuất kho thành công tổng cộng {formatNumber(result.totalExported)} đơn vị
                </p>
                <p className="mt-0.5 text-xs text-emerald-700">
                  Chế độ:{' '}
                  <span className="font-semibold">
                    {result.mode === 'FEFO' ? 'Tự động FEFO' : 'Theo lô cụ thể'}
                  </span>{' '}
                  · Phân bổ qua{' '}
                  <span className="font-semibold">{result.allocations.length}</span> lô hàng.
                </p>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Số lô</th>
                    <th className="px-4 py-2.5">Hạn SD</th>
                    <th className="px-4 py-2.5 text-right">Đã xuất</th>
                    <th className="px-4 py-2.5 text-right">Tồn trước → sau</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.allocations.map((allocation) => (
                    <tr key={allocation.movementId} className="bg-white">
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold text-slate-900">
                        {allocation.batchNumber}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {formatDateOnly(allocation.expiredAt)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-rose-600">
                        -{formatNumber(allocation.quantity)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-700">
                        <span className="inline-flex items-center gap-1.5 font-mono text-xs">
                          <span>{formatNumber(allocation.balanceBefore)}</span>
                          <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                          <span className="font-semibold text-slate-900">
                            {formatNumber(allocation.balanceAfter)}
                          </span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-end border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
              >
                Đóng
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5" noValidate>
            <div className="grid grid-cols-2 rounded-lg border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('FEFO');
                  setErrorMessage(null);
                }}
                disabled={isSubmitting}
                className={cn(
                  'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                  mode === 'FEFO'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                Tự động FEFO
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('BATCH');
                  setErrorMessage(null);
                }}
                disabled={isSubmitting}
                className={cn(
                  'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                  mode === 'BATCH'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                Theo lô cụ thể
              </button>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                <span className="leading-snug">{errorMessage}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="export-branch"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Chi nhánh xuất kho <span className="text-rose-500">*</span>
              </label>
              {isAdmin ? (
                <select
                  id="export-branch"
                  required
                  disabled={isSubmitting}
                  value={branchId}
                  onChange={(event) => {
                    setBranchId(event.target.value);
                    setBatchId('');
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
                >
                  <option value="">-- Chọn chi nhánh --</option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.code} — {branch.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700">
                  {currentUser?.branch
                    ? `${currentUser.branch.code} — ${currentUser.branch.name}`
                    : 'Chi nhánh hiện tại'}
                </div>
              )}
            </div>

            {mode === 'FEFO' ? (
              <>
                <div>
                  <label
                    htmlFor="export-product"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Sản phẩm <span className="text-rose-500">*</span>
                  </label>
                  <select
                    id="export-product"
                    required
                    disabled={isSubmitting}
                    value={productId}
                    onChange={(event) => setProductId(event.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
                  >
                    <option value="">-- Chọn sản phẩm --</option>
                    {products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.sku} — {product.name} ({product.unit})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2.5 text-xs text-sky-800">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" aria-hidden="true" />
                  <span>
                    Hệ thống tự động ưu tiên trừ các lô <strong>còn hạn sử dụng</strong> có hạn
                    gần nhất trước (FEFO).
                  </span>
                </div>
              </>
            ) : (
              <div>
                <label
                  htmlFor="export-batch"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Lô hàng khả dụng <span className="text-rose-500">*</span>
                </label>
                {isLoadingBatches ? (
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
                    id="export-batch"
                    required
                    disabled={isSubmitting || availableBatches.length === 0}
                    value={batchId}
                    onChange={(event) => setBatchId(event.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
                  >
                    {availableBatches.length === 0 ? (
                      <option value="">Không có lô khả dụng tại chi nhánh này</option>
                    ) : (
                      availableBatches.map((batch) => (
                        <option key={batch.id} value={batch.id}>
                          {batch.batchNumber} | {batch.product.sku} — {batch.product.name} | HSD:{' '}
                          {formatDateOnly(batch.expiredAt)} | Khả dụng:{' '}
                          {formatNumber(batch.quantityAvailable)} {batch.product.unit}
                        </option>
                      ))
                    )}
                  </select>
                )}

                {selectedBatch && (
                  <div className="mt-2 grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                    <div>
                      <span className="text-slate-500">Tồn thực tế</span>
                      <p className="font-semibold text-slate-900">
                        {formatNumber(selectedBatch.quantityOnHand)} {selectedBatch.product.unit}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Giữ chỗ</span>
                      <p className="font-semibold text-amber-700">
                        {formatNumber(selectedBatch.quantityReserved)} {selectedBatch.product.unit}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Khả dụng</span>
                      <p className="font-semibold text-emerald-700">
                        {formatNumber(selectedBatch.quantityAvailable)}{' '}
                        {selectedBatch.product.unit}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <label
                htmlFor="export-quantity"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Số lượng xuất{' '}
                {mode === 'FEFO' && selectedProduct
                  ? `(${selectedProduct.unit})`
                  : mode === 'BATCH' && selectedBatch
                    ? `(${selectedBatch.product.unit})`
                    : ''}{' '}
                <span className="text-rose-500">*</span>
              </label>
              <input
                id="export-quantity"
                type="number"
                required
                min={1}
                max={mode === 'BATCH' && selectedBatch ? selectedBatch.quantityAvailable : undefined}
                step={1}
                disabled={isSubmitting}
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                placeholder="10"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            <div>
              <label
                htmlFor="export-note"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Ghi chú
              </label>
              <textarea
                id="export-note"
                rows={2}
                maxLength={1000}
                disabled={isSubmitting}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Lý do xuất kho, mã phiếu xuất..."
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
                  (mode === 'BATCH' && (isLoadingBatches || !batchId))
                }
                className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-rose-400"
              >
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>Xác nhận xuất kho</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
