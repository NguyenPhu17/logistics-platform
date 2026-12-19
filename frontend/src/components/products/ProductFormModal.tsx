import { AlertCircle, Loader2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { getApiErrorMessage } from '../../api';
import type { CreateProductPayload, ProductItem, UpdateProductPayload } from '../../types';

interface ProductFormModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialProduct?: ProductItem | null;
  onClose: () => void;
  onCreate: (payload: CreateProductPayload) => Promise<void>;
  onUpdate: (id: string, payload: UpdateProductPayload) => Promise<void>;
}

export function ProductFormModal({
  open,
  mode,
  initialProduct = null,
  onClose,
  onCreate,
  onUpdate,
}: ProductFormModalProps) {
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [unit, setUnit] = useState('');
  const [minStockThreshold, setMinStockThreshold] = useState('0');
  const [isActive, setIsActive] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    setErrorMessage(null);

    if (mode === 'edit' && initialProduct) {
      setSku(initialProduct.sku);
      setName(initialProduct.name);
      setDescription(initialProduct.description ?? '');
      setUnit(initialProduct.unit);
      setMinStockThreshold(String(initialProduct.minStockThreshold));
      setIsActive(initialProduct.isActive);
      return;
    }

    setSku('');
    setName('');
    setDescription('');
    setUnit('');
    setMinStockThreshold('0');
    setIsActive(true);
  }, [open, mode, initialProduct]);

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
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, isSubmitting, onClose]);

  if (!open) {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const normalizedSku = sku.trim().toUpperCase();
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    const trimmedUnit = unit.trim();
    const thresholdRaw = minStockThreshold.trim();
    const parsedThreshold = thresholdRaw === '' ? 0 : Number(thresholdRaw);

    if (!normalizedSku) {
      setErrorMessage('Vui lòng nhập mã SKU.');
      return;
    }
    if (normalizedSku.length > 64) {
      setErrorMessage('Mã SKU không được vượt quá 64 ký tự.');
      return;
    }
    if (!trimmedName) {
      setErrorMessage('Vui lòng nhập tên sản phẩm.');
      return;
    }
    if (trimmedName.length > 200) {
      setErrorMessage('Tên sản phẩm không được vượt quá 200 ký tự.');
      return;
    }
    if (!trimmedUnit) {
      setErrorMessage('Vui lòng nhập đơn vị tính.');
      return;
    }
    if (trimmedUnit.length > 32) {
      setErrorMessage('Đơn vị tính không được vượt quá 32 ký tự.');
      return;
    }
    if (!Number.isInteger(parsedThreshold) || parsedThreshold < 0) {
      setErrorMessage('Ngưỡng tồn tối thiểu phải là số nguyên không âm (>= 0).');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        sku: normalizedSku,
        name: trimmedName,
        description: trimmedDescription.length > 0 ? trimmedDescription : null,
        unit: trimmedUnit,
        minStockThreshold: parsedThreshold,
        isActive,
      };

      if (mode === 'create') {
        await onCreate(payload);
      } else if (initialProduct) {
        await onUpdate(initialProduct.id, payload);
      }
      onClose();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Không thể lưu thông tin sản phẩm.'));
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
        aria-labelledby="product-form-modal-title"
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="product-form-modal-title" className="text-base font-semibold text-slate-900">
              {mode === 'create' ? 'Thêm sản phẩm mới' : 'Chỉnh sửa sản phẩm'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {mode === 'create'
                ? 'Khai báo SKU dùng chung toàn hệ thống và ngưỡng cảnh báo tồn tối thiểu.'
                : 'Cập nhật thông tin sản phẩm, đơn vị tính hoặc ngưỡng cảnh báo.'}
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

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="product-sku"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Mã SKU <span className="text-rose-500">*</span>
              </label>
              <input
                id="product-sku"
                type="text"
                required
                maxLength={64}
                disabled={isSubmitting}
                value={sku}
                onChange={(event) => setSku(event.target.value.toUpperCase())}
                placeholder="SKU-PKG-001"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            <div>
              <label
                htmlFor="product-unit"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Đơn vị tính <span className="text-rose-500">*</span>
              </label>
              <input
                id="product-unit"
                type="text"
                required
                maxLength={32}
                disabled={isSubmitting}
                value={unit}
                onChange={(event) => setUnit(event.target.value)}
                placeholder="hộp, thùng, cái, kg"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="product-name"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Tên sản phẩm <span className="text-rose-500">*</span>
            </label>
            <input
              id="product-name"
              type="text"
              required
              maxLength={200}
              disabled={isSubmitting}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Thùng carton 5 lớp 40x30x25"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>

          <div>
            <label
              htmlFor="product-description"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Mô tả
            </label>
            <textarea
              id="product-description"
              rows={2}
              disabled={isSubmitting}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Thông tin quy cách đóng gói hoặc ghi chú sản phẩm..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="product-min-stock"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Ngưỡng tồn tối thiểu
              </label>
              <input
                id="product-min-stock"
                type="number"
                min={0}
                step={1}
                disabled={isSubmitting}
                value={minStockThreshold}
                onChange={(event) => setMinStockThreshold(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            <div>
              <label
                htmlFor="product-status"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Trạng thái
              </label>
              <select
                id="product-status"
                disabled={isSubmitting}
                value={isActive ? 'active' : 'inactive'}
                onChange={(event) => setIsActive(event.target.value === 'active')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="active">Đang kinh doanh</option>
                <option value="inactive">Ngừng kinh doanh</option>
              </select>
            </div>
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
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-400"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>{mode === 'create' ? 'Tạo sản phẩm' : 'Lưu thay đổi'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
