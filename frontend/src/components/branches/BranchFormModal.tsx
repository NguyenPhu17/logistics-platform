import { AlertCircle, Loader2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { getApiErrorMessage } from '../../api';
import type { BranchItem, CreateBranchPayload, UpdateBranchPayload } from '../../types';

interface BranchFormModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialBranch?: BranchItem | null;
  onClose: () => void;
  onCreate: (payload: CreateBranchPayload) => Promise<void>;
  onUpdate: (id: string, payload: UpdateBranchPayload) => Promise<void>;
}

export function BranchFormModal({
  open,
  mode,
  initialBranch = null,
  onClose,
  onCreate,
  onUpdate,
}: BranchFormModalProps) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    setErrorMessage(null);

    if (mode === 'edit' && initialBranch) {
      setCode(initialBranch.code);
      setName(initialBranch.name);
      setAddress(initialBranch.address);
      setPhone(initialBranch.phone ?? '');
      setIsActive(initialBranch.isActive);
      return;
    }

    setCode('');
    setName('');
    setAddress('');
    setPhone('');
    setIsActive(true);
  }, [open, mode, initialBranch]);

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

    const normalizedCode = code.trim().toUpperCase();
    const trimmedName = name.trim();
    const trimmedAddress = address.trim();
    const trimmedPhone = phone.trim();

    if (!normalizedCode) {
      setErrorMessage('Vui lòng nhập mã chi nhánh.');
      return;
    }
    if (normalizedCode.length > 32) {
      setErrorMessage('Mã chi nhánh không được vượt quá 32 ký tự.');
      return;
    }
    if (!trimmedName) {
      setErrorMessage('Vui lòng nhập tên chi nhánh.');
      return;
    }
    if (trimmedName.length > 150) {
      setErrorMessage('Tên chi nhánh không được vượt quá 150 ký tự.');
      return;
    }
    if (!trimmedAddress) {
      setErrorMessage('Vui lòng nhập địa chỉ chi nhánh.');
      return;
    }
    if (trimmedPhone.length > 20) {
      setErrorMessage('Số điện thoại không được vượt quá 20 ký tự.');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        code: normalizedCode,
        name: trimmedName,
        address: trimmedAddress,
        phone: trimmedPhone.length > 0 ? trimmedPhone : null,
        isActive,
      };

      if (mode === 'create') {
        await onCreate(payload);
      } else if (initialBranch) {
        await onUpdate(initialBranch.id, payload);
      }
      onClose();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Không thể lưu thông tin chi nhánh.'));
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
        aria-labelledby="branch-form-modal-title"
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="branch-form-modal-title" className="text-base font-semibold text-slate-900">
              {mode === 'create' ? 'Thêm chi nhánh mới' : 'Chỉnh sửa chi nhánh'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {mode === 'create'
                ? 'Khai báo chi nhánh kho mới với mã định danh duy nhất.'
                : 'Cập nhật thông tin liên hệ, địa chỉ hoặc trạng thái hoạt động.'}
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
                htmlFor="branch-code"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Mã chi nhánh <span className="text-rose-500">*</span>
              </label>
              <input
                id="branch-code"
                type="text"
                required
                maxLength={32}
                disabled={isSubmitting}
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                placeholder="WH-DN-01"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            <div>
              <label
                htmlFor="branch-status"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Trạng thái
              </label>
              <select
                id="branch-status"
                disabled={isSubmitting}
                value={isActive ? 'active' : 'inactive'}
                onChange={(event) => setIsActive(event.target.value === 'active')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="active">Hoạt động</option>
                <option value="inactive">Ngừng hoạt động</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="branch-name"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Tên chi nhánh <span className="text-rose-500">*</span>
            </label>
            <input
              id="branch-name"
              type="text"
              required
              maxLength={150}
              disabled={isSubmitting}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Kho Miền Trung - Đà Nẵng"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>

          <div>
            <label
              htmlFor="branch-address"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Địa chỉ <span className="text-rose-500">*</span>
            </label>
            <textarea
              id="branch-address"
              required
              rows={2}
              disabled={isSubmitting}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder="Số 123 Nguyễn Văn Linh, Quận Hải Châu, Đà Nẵng"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>

          <div>
            <label
              htmlFor="branch-phone"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Số điện thoại
            </label>
            <input
              id="branch-phone"
              type="tel"
              maxLength={20}
              disabled={isSubmitting}
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="0236 3888 999"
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
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-400"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>{mode === 'create' ? 'Tạo chi nhánh' : 'Lưu thay đổi'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
