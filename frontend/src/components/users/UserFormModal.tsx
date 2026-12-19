import { AlertCircle, Eye, EyeOff, Loader2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { getApiErrorMessage } from '../../api';
import { ROLE_LABELS, USER_ROLES } from '../../lib/roles';
import type {
  BranchSummary,
  CreateUserPayload,
  UpdateUserPayload,
  UserItem,
  UserRole,
} from '../../types';

const CUSTOM_BRANCH_VALUE = '__custom__';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface UserFormModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialUser?: UserItem | null;
  branches: BranchSummary[];
  onClose: () => void;
  onCreate: (payload: CreateUserPayload) => Promise<void>;
  onUpdate: (id: string, payload: UpdateUserPayload) => Promise<void>;
}

export function UserFormModal({
  open,
  mode,
  initialUser = null,
  branches,
  onClose,
  onCreate,
  onUpdate,
}: UserFormModalProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole>('DISPATCHER');
  const [branchSelection, setBranchSelection] = useState('');
  const [customBranchId, setCustomBranchId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    setErrorMessage(null);
    setPassword('');
    setShowPassword(false);

    if (mode === 'edit' && initialUser) {
      setEmail(initialUser.email);
      setFullName(initialUser.fullName);
      setRole(initialUser.role);
      setIsActive(initialUser.isActive);

      if (!initialUser.branchId) {
        setBranchSelection('');
        setCustomBranchId('');
      } else if (branches.some((branch) => branch.id === initialUser.branchId)) {
        setBranchSelection(initialUser.branchId);
        setCustomBranchId('');
      } else {
        setBranchSelection(CUSTOM_BRANCH_VALUE);
        setCustomBranchId(initialUser.branchId);
      }
      return;
    }

    setEmail('');
    setFullName('');
    setRole('DISPATCHER');
    setIsActive(true);
    if (branches.length > 0) {
      setBranchSelection(branches[0].id);
      setCustomBranchId('');
    } else {
      setBranchSelection(CUSTOM_BRANCH_VALUE);
      setCustomBranchId('');
    }
  }, [open, mode, initialUser, branches]);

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

  const requiresBranch = role !== 'ADMIN';
  const resolvedBranchId =
    branchSelection === CUSTOM_BRANCH_VALUE
      ? customBranchId.trim()
      : branchSelection.trim();

  const handleRoleChange = (nextRole: UserRole) => {
    setRole(nextRole);
    setErrorMessage(null);
    if (nextRole !== 'ADMIN' && !branchSelection) {
      if (branches.length > 0) {
        setBranchSelection(branches[0].id);
      } else {
        setBranchSelection(CUSTOM_BRANCH_VALUE);
      }
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedFullName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (mode === 'create') {
      if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
        setErrorMessage('Vui lòng nhập địa chỉ email hợp lệ.');
        return;
      }
      if (password.length < 8) {
        setErrorMessage('Mật khẩu phải có ít nhất 8 ký tự.');
        return;
      }
    } else if (password.length > 0 && password.length < 8) {
      setErrorMessage('Mật khẩu mới phải có ít nhất 8 ký tự.');
      return;
    }

    if (!trimmedFullName) {
      setErrorMessage('Vui lòng nhập họ tên người dùng.');
      return;
    }

    if (requiresBranch && !resolvedBranchId) {
      setErrorMessage('Tài khoản khác vai trò Quản trị viên bắt buộc phải gắn chi nhánh.');
      return;
    }

    if (resolvedBranchId && !UUID_REGEX.test(resolvedBranchId)) {
      setErrorMessage('Mã chi nhánh (branchId) phải đúng định dạng UUID.');
      return;
    }

    const branchIdValue: string | null = resolvedBranchId || null;

    setIsSubmitting(true);
    try {
      if (mode === 'create') {
        await onCreate({
          email: trimmedEmail,
          password,
          fullName: trimmedFullName,
          role,
          branchId: branchIdValue,
          isActive,
        });
      } else if (initialUser) {
        const payload: UpdateUserPayload = {
          fullName: trimmedFullName,
          role,
          branchId: branchIdValue,
          isActive,
        };
        if (password.length > 0) {
          payload.password = password;
        }
        await onUpdate(initialUser.id, payload);
      }
      onClose();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Không thể lưu thông tin người dùng.'));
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
        aria-labelledby="user-form-modal-title"
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="user-form-modal-title" className="text-base font-semibold text-slate-900">
              {mode === 'create' ? 'Tạo người dùng mới' : 'Chỉnh sửa người dùng'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {mode === 'create'
                ? 'Khai báo tài khoản nội bộ, phân quyền vai trò và phạm vi chi nhánh.'
                : 'Cập nhật thông tin, vai trò, chi nhánh hoặc đặt lại mật khẩu.'}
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
            <label htmlFor="user-email" className="mb-1.5 block text-sm font-medium text-slate-700">
              Email <span className="text-rose-500">*</span>
            </label>
            <input
              id="user-email"
              type="email"
              required
              disabled={mode === 'edit' || isSubmitting}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="nhanvien@logistics.local"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>

          <div>
            <label
              htmlFor="user-full-name"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Họ và tên <span className="text-rose-500">*</span>
            </label>
            <input
              id="user-full-name"
              type="text"
              required
              maxLength={150}
              disabled={isSubmitting}
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Nguyễn Văn A"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="user-role" className="mb-1.5 block text-sm font-medium text-slate-700">
                Vai trò <span className="text-rose-500">*</span>
              </label>
              <select
                id="user-role"
                disabled={isSubmitting}
                value={role}
                onChange={(event) => handleRoleChange(event.target.value as UserRole)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              >
                {USER_ROLES.map((item) => (
                  <option key={item} value={item}>
                    {ROLE_LABELS[item]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="user-status"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Trạng thái
              </label>
              <select
                id="user-status"
                disabled={isSubmitting}
                value={isActive ? 'active' : 'inactive'}
                onChange={(event) => setIsActive(event.target.value === 'active')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="active">Hoạt động</option>
                <option value="inactive">Đã khóa</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="user-branch-select"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Chi nhánh {requiresBranch && <span className="text-rose-500">*</span>}
            </label>
            <select
              id="user-branch-select"
              disabled={isSubmitting}
              value={branchSelection}
              onChange={(event) => setBranchSelection(event.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
            >
              {role === 'ADMIN' && <option value="">Toàn hệ thống (không gắn chi nhánh)</option>}
              {requiresBranch && branches.length === 0 && (
                <option value={CUSTOM_BRANCH_VALUE}>Nhập UUID chi nhánh thủ công</option>
              )}
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.code} - {branch.name}
                </option>
              ))}
              {(role === 'ADMIN' || branches.length > 0) && (
                <option value={CUSTOM_BRANCH_VALUE}>Nhập UUID chi nhánh thủ công...</option>
              )}
            </select>
            {branchSelection === CUSTOM_BRANCH_VALUE && (
              <input
                type="text"
                disabled={isSubmitting}
                value={customBranchId}
                onChange={(event) => setCustomBranchId(event.target.value)}
                placeholder="VD: 550e8400-e29b-41d4-a716-446655440000"
                className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
            )}
            <p className="mt-1 text-xs text-slate-500">
              {requiresBranch
                ? 'Vai trò này bắt buộc gắn một chi nhánh hợp lệ.'
                : 'Quản trị viên có thể để trống để quản trị toàn hệ thống.'}
            </p>
          </div>

          <div>
            <label
              htmlFor="user-password"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              {mode === 'create' ? (
                <>
                  Mật khẩu <span className="text-rose-500">*</span>
                </>
              ) : (
                'Mật khẩu mới (tùy chọn)'
              )}
            </label>
            <div className="relative">
              <input
                id="user-password"
                type={showPassword ? 'text' : 'password'}
                required={mode === 'create'}
                minLength={8}
                maxLength={128}
                disabled={isSubmitting}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={
                  mode === 'create'
                    ? 'Tối thiểu 8 ký tự'
                    : 'Để trống nếu không muốn đổi mật khẩu'
                }
                autoComplete="new-password"
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                disabled={isSubmitting}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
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
              <span>{mode === 'create' ? 'Tạo tài khoản' : 'Lưu thay đổi'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
