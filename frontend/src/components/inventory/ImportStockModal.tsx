import { AlertCircle, Loader2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { getApiErrorMessage, inventoryApi } from '../../api';
import type {
  AuthUser,
  BranchItem,
  ImportInventoryResult,
  ProductItem,
} from '../../types';
import { getTodayDateInputValue } from './inventoryUtils';

interface ImportStockModalProps {
  open: boolean;
  currentUser: AuthUser | null;
  branches: BranchItem[];
  products: ProductItem[];
  initialBranchId?: string;
  initialProductId?: string;
  onClose: () => void;
  onSuccess: (result: ImportInventoryResult) => void;
}

export function ImportStockModal({
  open,
  currentUser,
  branches,
  products,
  initialBranchId,
  initialProductId,
  onClose,
  onSuccess,
}: ImportStockModalProps) {
  const isAdmin = currentUser?.role === 'ADMIN';
  const lockedBranchId = isAdmin ? '' : (currentUser?.branchId ?? '');

  const [branchId, setBranchId] = useState('');
  const [productId, setProductId] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [quantity, setQuantity] = useState('');
  const [expiredAt, setExpiredAt] = useState('');
  const [manufacturedAt, setManufacturedAt] = useState('');
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const activeBranches = branches.filter((b) => b.isActive);
  const activeProducts = products.filter((p) => p.isActive);
  const today = getTodayDateInputValue();

  useEffect(() => {
    if (!open) {
      return;
    }
    setErrorMessage(null);
    setBranchId(
      isAdmin
        ? (initialBranchId || activeBranches[0]?.id || '')
        : lockedBranchId,
    );
    setProductId(initialProductId || activeProducts[0]?.id || '');
    setBatchNumber('');
    setQuantity('');
    setExpiredAt('');
    setManufacturedAt('');
    setNote('');
  }, [open, isAdmin, lockedBranchId, initialBranchId, initialProductId]);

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

  const effectiveBranchId = isAdmin ? branchId : lockedBranchId;
  const selectedProduct = products.find((p) => p.id === productId);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!effectiveBranchId) {
      setErrorMessage('Vui lòng chọn chi nhánh nhập kho.');
      return;
    }
    if (!productId) {
      setErrorMessage('Vui lòng chọn sản phẩm.');
      return;
    }
    const normalizedBatchNumber = batchNumber.trim().toUpperCase();
    if (!normalizedBatchNumber) {
      setErrorMessage('Vui lòng nhập số lô.');
      return;
    }
    if (normalizedBatchNumber.length > 64) {
      setErrorMessage('Số lô không được vượt quá 64 ký tự.');
      return;
    }
    const parsedQuantity = Number(quantity);
    if (!quantity.trim() || !Number.isInteger(parsedQuantity) || parsedQuantity < 1) {
      setErrorMessage('Số lượng nhập phải là số nguyên dương (> 0).');
      return;
    }
    if (!expiredAt) {
      setErrorMessage('Vui lòng chọn hạn sử dụng.');
      return;
    }
    if (expiredAt < today) {
      setErrorMessage('Hạn sử dụng không được nằm trong quá khứ.');
      return;
    }
    if (manufacturedAt && manufacturedAt > expiredAt) {
      setErrorMessage('Ngày sản xuất phải trước hoặc bằng hạn sử dụng.');
      return;
    }

    setIsSubmitting(true);
    try {
      const trimmedNote = note.trim();
      const result = await inventoryApi.importStock({
        branchId: effectiveBranchId,
        productId,
        batchNumber: normalizedBatchNumber,
        quantity: parsedQuantity,
        expiredAt,
        ...(manufacturedAt ? { manufacturedAt } : {}),
        ...(trimmedNote ? { note: trimmedNote } : {}),
      });
      onSuccess(result);
      onClose();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Không thể nhập kho. Vui lòng thử lại.'));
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
        aria-labelledby="import-stock-modal-title"
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="import-stock-modal-title" className="text-base font-semibold text-slate-900">
              Nhập kho theo lô
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Tạo lô hàng mới hoặc cộng dồn nếu trùng số lô và hạn sử dụng tại chi nhánh.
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

          <div>
            <label
              htmlFor="import-branch"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Chi nhánh nhập kho <span className="text-rose-500">*</span>
            </label>
            {isAdmin ? (
              <select
                id="import-branch"
                required
                disabled={isSubmitting}
                value={branchId}
                onChange={(event) => setBranchId(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="">-- Chọn chi nhánh --</option>
                {activeBranches.map((branch) => (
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

          <div>
            <label
              htmlFor="import-product"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Sản phẩm <span className="text-rose-500">*</span>
            </label>
            <select
              id="import-product"
              required
              disabled={isSubmitting}
              value={productId}
              onChange={(event) => setProductId(event.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
            >
              <option value="">-- Chọn sản phẩm --</option>
              {activeProducts.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.sku} — {product.name} ({product.unit})
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="import-batch-number"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Số lô <span className="text-rose-500">*</span>
              </label>
              <input
                id="import-batch-number"
                type="text"
                required
                maxLength={64}
                disabled={isSubmitting}
                value={batchNumber}
                onChange={(event) => setBatchNumber(event.target.value.toUpperCase())}
                placeholder="LOT-202612-001"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            <div>
              <label
                htmlFor="import-quantity"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Số lượng nhập {selectedProduct ? `(${selectedProduct.unit})` : ''}{' '}
                <span className="text-rose-500">*</span>
              </label>
              <input
                id="import-quantity"
                type="number"
                required
                min={1}
                step={1}
                disabled={isSubmitting}
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                placeholder="100"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="import-expired-at"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Hạn sử dụng <span className="text-rose-500">*</span>
              </label>
              <input
                id="import-expired-at"
                type="date"
                required
                min={today}
                disabled={isSubmitting}
                value={expiredAt}
                onChange={(event) => setExpiredAt(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            <div>
              <label
                htmlFor="import-manufactured-at"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Ngày sản xuất
              </label>
              <input
                id="import-manufactured-at"
                type="date"
                max={expiredAt || undefined}
                disabled={isSubmitting}
                value={manufacturedAt}
                onChange={(event) => setManufacturedAt(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="import-note"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Ghi chú
            </label>
            <textarea
              id="import-note"
              rows={2}
              maxLength={1000}
              disabled={isSubmitting}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Số phiếu nhập, nhà cung cấp hoặc ghi chú..."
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
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-emerald-400"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>Xác nhận nhập kho</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
