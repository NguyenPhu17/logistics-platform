import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Package,
  Phone,
  RefreshCw,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  deliveryOrdersApi,
  getApiErrorMessage,
  getApiErrorStatus,
  usersApi,
} from '../../api';
import {
  DELIVERY_STATUS_META,
  DELIVERY_TRANSITIONS,
  isTerminalDeliveryStatus,
  type DeliveryTransitionOption,
} from '../../lib/deliveryStatus';
import { cn } from '../../lib/cn';
import { ROLE_LABELS } from '../../lib/roles';
import {
  formatDateOnly,
  formatDateTime,
  formatNumber,
} from '../inventory/inventoryUtils';
import type {
  AuthUser,
  DeliveryOrderDetail,
  DeliveryOrderUserSummary,
  DeliveryStatus,
  UserItem,
} from '../../types';
import { DeliveryStatusBadge } from './DeliveryStatusBadge';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface DeliveryOrderDetailModalProps {
  orderId: string | null;
  refreshSignal: number;
  currentUser: AuthUser | null;
  knownBranchUsers: DeliveryOrderUserSummary[];
  onClose: () => void;
  onOrderUpdated: (order: DeliveryOrderDetail) => void;
}

export function DeliveryOrderDetailModal({
  orderId,
  refreshSignal,
  currentUser,
  knownBranchUsers,
  onClose,
  onOrderUpdated,
}: DeliveryOrderDetailModalProps) {
  const isAdmin = currentUser?.role === 'ADMIN';
  const canAssign =
    currentUser?.role === 'ADMIN' || currentUser?.role === 'WAREHOUSE_MANAGER';
  const canUpdateStatus =
    currentUser?.role === 'ADMIN' ||
    currentUser?.role === 'WAREHOUSE_MANAGER' ||
    currentUser?.role === 'DISPATCHER';

  const [order, setOrder] = useState<DeliveryOrderDetail | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [adminUsers, setAdminUsers] = useState<UserItem[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);
  const [usersLoadError, setUsersLoadError] = useState<string | null>(null);

  const [selectedAssigneeId, setSelectedAssigneeId] = useState('');
  const [manualAssigneeUuid, setManualAssigneeUuid] = useState('');
  const [useManualUuid, setUseManualUuid] = useState(false);
  const [isAssigning, setIsAssigning] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [assignSuccess, setAssignSuccess] = useState<string | null>(null);

  const [activeTargetStatus, setActiveTargetStatus] = useState<DeliveryStatus | null>(null);
  const [statusNote, setStatusNote] = useState('');
  const [failedReason, setFailedReason] = useState('');
  const [restock, setRestock] = useState(true);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null);

  const fetchOrderDetail = useCallback(
    async (targetOrderId: string, silent: boolean) => {
      if (silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setLoadError(null);

      try {
        const data = await deliveryOrdersApi.getOrder(targetOrderId);
        setOrder(data);
        return data;
      } catch (error) {
        if (!silent) {
          setOrder(null);
        }
        setLoadError(getApiErrorMessage(error, 'Không thể tải chi tiết đơn giao hàng.'));
        return null;
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [],
  );

  // Initial load when orderId changes
  useEffect(() => {
    if (!orderId) {
      setOrder(null);
      setLoadError(null);
      setAssignError(null);
      setAssignSuccess(null);
      setStatusError(null);
      setStatusSuccess(null);
      setActiveTargetStatus(null);
      setStatusNote('');
      setFailedReason('');
      setRestock(true);
      setSelectedAssigneeId('');
      setManualAssigneeUuid('');
      setUseManualUuid(false);
      setAdminUsers([]);
      setUsersLoadError(null);
      return;
    }

    setAssignError(null);
    setAssignSuccess(null);
    setStatusError(null);
    setStatusSuccess(null);
    setActiveTargetStatus(null);
    setStatusNote('');
    setFailedReason('');
    setRestock(true);
    setManualAssigneeUuid('');
    setUseManualUuid(false);

    void fetchOrderDetail(orderId, false);
  }, [orderId, fetchOrderDetail]);

  // Real-time silent refresh when parent bumps refreshSignal for this order
  useEffect(() => {
    if (!orderId || refreshSignal === 0) {
      return;
    }
    void fetchOrderDetail(orderId, true);
  }, [orderId, refreshSignal, fetchOrderDetail]);

  // Sync default selectedAssigneeId when order loads (without overwriting manual selection on silent refresh)
  useEffect(() => {
    if (!order) {
      return;
    }
    setSelectedAssigneeId((prev) => prev || order.assignedTo || '');
  }, [order]);

  // If real-time update moved order to terminal or made activeTargetStatus invalid, close transition form
  useEffect(() => {
    if (!order || !activeTargetStatus) {
      return;
    }
    const stillAllowed = DELIVERY_TRANSITIONS[order.status].some(
      (opt) => opt.targetStatus === activeTargetStatus,
    );
    if (!stillAllowed) {
      setActiveTargetStatus(null);
    }
  }, [order, activeTargetStatus]);

  // Load branch users ONLY when role is ADMIN (WAREHOUSE_MANAGER gets 403 on GET /users)
  useEffect(() => {
    if (!orderId || !isAdmin || !order?.branchId) {
      return;
    }

    let cancelled = false;
    setIsLoadingUsers(true);
    setUsersLoadError(null);

    usersApi
      .listUsers({
        branchId: order.branchId,
        isActive: true,
        limit: 100,
      })
      .then((res) => {
        if (!cancelled) {
          setAdminUsers(res.data);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setUsersLoadError(
            getApiErrorMessage(error, 'Không thể tải danh sách nhân viên chi nhánh.'),
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingUsers(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [orderId, isAdmin, order?.branchId]);

  useEffect(() => {
    if (!orderId) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isAssigning && !isUpdatingStatus) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [orderId, isAssigning, isUpdatingStatus, onClose]);

  const assigneeOptions = useMemo<DeliveryOrderUserSummary[]>(() => {
    const map = new Map<string, DeliveryOrderUserSummary>();

    if (isAdmin) {
      for (const u of adminUsers) {
        map.set(u.id, {
          id: u.id,
          fullName: u.fullName,
          email: u.email,
          role: u.role,
        });
      }
    } else {
      for (const u of knownBranchUsers) {
        map.set(u.id, u);
      }
    }

    if (order?.assignee && !map.has(order.assignee.id)) {
      map.set(order.assignee.id, order.assignee);
    }
    if (order?.creator && !map.has(order.creator.id)) {
      map.set(order.creator.id, order.creator);
    }
    if (
      currentUser &&
      (currentUser.role === 'ADMIN' || currentUser.branchId === order?.branchId) &&
      !map.has(currentUser.id)
    ) {
      map.set(currentUser.id, {
        id: currentUser.id,
        fullName: currentUser.fullName,
        email: currentUser.email,
        role: currentUser.role,
      });
    }

    return Array.from(map.values()).sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi'));
  }, [isAdmin, adminUsers, knownBranchUsers, order?.assignee, order?.creator, order?.branchId, currentUser]);

  if (!orderId) {
    return null;
  }

  const isTerminal = order ? isTerminalDeliveryStatus(order.status) : false;
  const availableTransitions: readonly DeliveryTransitionOption[] = order
    ? DELIVERY_TRANSITIONS[order.status]
    : [];
  const selectedTransition = availableTransitions.find(
    (opt) => opt.targetStatus === activeTargetStatus,
  );

  const handleAssignSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!order) {
      return;
    }

    const targetUserId = useManualUuid ? manualAssigneeUuid.trim() : selectedAssigneeId.trim();
    if (!targetUserId) {
      setAssignError('Vui lòng chọn hoặc nhập UUID nhân viên phụ trách.');
      return;
    }
    if (!UUID_REGEX.test(targetUserId)) {
      setAssignError('UUID nhân viên không hợp lệ.');
      return;
    }

    setAssignError(null);
    setAssignSuccess(null);
    setIsAssigning(true);

    try {
      const updated = await deliveryOrdersApi.assignOrder(order.id, {
        assignedTo: targetUserId,
      });
      setOrder(updated);
      setSelectedAssigneeId(updated.assignedTo ?? '');
      setManualAssigneeUuid('');
      setUseManualUuid(false);
      setAssignSuccess(
        updated.assignee
          ? `Đã gán đơn cho ${updated.assignee.fullName}.`
          : 'Đã cập nhật nhân viên phụ trách.',
      );
      onOrderUpdated(updated);
    } catch (error) {
      const status = getApiErrorStatus(error);
      if (status === 409) {
        setAssignError(
          `Xung đột trạng thái/phiên bản: ${getApiErrorMessage(error)}. Đã tự động tải lại đơn.`,
        );
        void fetchOrderDetail(order.id, true);
      } else {
        setAssignError(getApiErrorMessage(error, 'Không thể gán nhân viên phụ trách.'));
      }
    } finally {
      setIsAssigning(false);
    }
  };

  const handleAssignToMe = async () => {
    if (!order || !currentUser) {
      return;
    }
    setAssignError(null);
    setAssignSuccess(null);
    setIsAssigning(true);

    try {
      const updated = await deliveryOrdersApi.assignOrder(order.id, {
        assignedTo: currentUser.id,
      });
      setOrder(updated);
      setSelectedAssigneeId(updated.assignedTo ?? '');
      setUseManualUuid(false);
      setAssignSuccess(`Đã tự gán đơn cho ${currentUser.fullName}.`);
      onOrderUpdated(updated);
    } catch (error) {
      const status = getApiErrorStatus(error);
      if (status === 409) {
        setAssignError(
          `Xung đột trạng thái/phiên bản: ${getApiErrorMessage(error)}. Đã tự động tải lại đơn.`,
        );
        void fetchOrderDetail(order.id, true);
      } else {
        setAssignError(getApiErrorMessage(error, 'Không thể tự gán đơn.'));
      }
    } finally {
      setIsAssigning(false);
    }
  };

  const handleOpenTransition = (option: DeliveryTransitionOption) => {
    setActiveTargetStatus(option.targetStatus);
    setStatusNote('');
    setFailedReason('');
    setRestock(true);
    setStatusError(null);
    setStatusSuccess(null);
  };

  const handleStatusSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!order || !selectedTransition) {
      return;
    }

    const trimmedNote = statusNote.trim();
    const trimmedReason = failedReason.trim();

    if (selectedTransition.requiresFailedReason && !trimmedReason) {
      setStatusError('Vui lòng nhập lý do thất bại.');
      return;
    }
    if (trimmedNote.length > 1000) {
      setStatusError('Ghi chú không được vượt quá 1000 ký tự.');
      return;
    }
    if (trimmedReason.length > 1000) {
      setStatusError('Lý do thất bại không được vượt quá 1000 ký tự.');
      return;
    }

    setStatusError(null);
    setStatusSuccess(null);
    setIsUpdatingStatus(true);

    try {
      const updated = await deliveryOrdersApi.updateStatus(order.id, {
        status: selectedTransition.targetStatus,
        ...(trimmedNote ? { note: trimmedNote } : {}),
        ...(selectedTransition.requiresFailedReason ? { failedReason: trimmedReason } : {}),
        ...(selectedTransition.supportsRestock ? { restock } : {}),
        version: order.version,
      });

      setOrder(updated);
      setActiveTargetStatus(null);
      setStatusNote('');
      setFailedReason('');
      setRestock(true);
      setStatusSuccess(
        `Đã chuyển trạng thái sang ${DELIVERY_STATUS_META[updated.status].label} (${updated.status}).`,
      );
      onOrderUpdated(updated);
    } catch (error) {
      const status = getApiErrorStatus(error);
      if (status === 409) {
        setStatusError(
          `Xung đột cập nhật (409 Conflict): ${getApiErrorMessage(error, 'Đơn hàng vừa được cập nhật ở nơi khác.')} Hệ thống đã tải lại dữ liệu mới nhất.`,
        );
        await fetchOrderDetail(order.id, true);
      } else {
        setStatusError(getApiErrorMessage(error, 'Không thể cập nhật trạng thái đơn hàng.'));
      }
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-end bg-slate-950/40 backdrop-blur-[1px]"
      onClick={() => {
        if (!isAssigning && !isUpdatingStatus) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delivery-order-detail-title"
        className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="delivery-order-detail-title"
                className="truncate text-base font-semibold text-slate-900"
              >
                {order ? `Đơn hàng ${order.orderCode}` : 'Chi tiết đơn giao hàng'}
              </h2>
              {order && <DeliveryStatusBadge status={order.status} showCode />}
              {isRefreshing && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  Đang đồng bộ
                </span>
              )}
            </div>
            {order && (
              <p className="mt-0.5 text-xs text-slate-500">
                Phiên bản v{order.version} · Cập nhật lúc {formatDateTime(order.updatedAt)}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {order && (
              <button
                type="button"
                onClick={() => void fetchOrderDetail(order.id, true)}
                disabled={isRefreshing || isLoading}
                title="Làm mới chi tiết đơn"
                aria-label="Làm mới chi tiết đơn"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
              >
                <RefreshCw
                  className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')}
                  aria-hidden="true"
                />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={isAssigning || isUpdatingStatus}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              aria-label="Đóng"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-20 text-sm text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" aria-hidden="true" />
              <span>Đang tải chi tiết đơn giao hàng...</span>
            </div>
          ) : !order ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {loadError ?? 'Không tìm thấy đơn giao hàng.'}
            </div>
          ) : (
            <div className="space-y-5">
              {loadError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{loadError}</span>
                </div>
              )}

              {/* Failed reason alert */}
              {order.status === 'FAILED' && order.failedReason && (
                <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Lý do giao thất bại</p>
                    <p className="mt-0.5 text-xs text-rose-700">{order.failedReason}</p>
                  </div>
                </div>
              )}

              {/* General info */}
              <section className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Chi nhánh
                  </div>
                  <p className="text-sm font-medium text-slate-900">
                    {order.branch.code} — {order.branch.name}
                  </p>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    <User className="h-3.5 w-3.5" aria-hidden="true" />
                    Người nhận
                  </div>
                  <p className="text-sm font-medium text-slate-900">{order.recipientName}</p>
                  <p className="flex items-center gap-1 text-xs text-slate-600">
                    <Phone className="h-3 w-3 text-slate-400" aria-hidden="true" />
                    {order.recipientPhone}
                  </p>
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    Địa chỉ giao hàng
                  </div>
                  <p className="text-sm text-slate-800">{order.deliveryAddress}</p>
                </div>

                <div className="space-y-1">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Người tạo đơn
                  </p>
                  <p className="text-sm font-medium text-slate-900">{order.creator.fullName}</p>
                  <p className="text-xs text-slate-500">
                    {ROLE_LABELS[order.creator.role]} · {formatDateTime(order.createdAt)}
                  </p>
                </div>

                <div className="space-y-1">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Nhân viên phụ trách
                  </p>
                  {order.assignee ? (
                    <>
                      <p className="text-sm font-medium text-slate-900">
                        {order.assignee.fullName}
                      </p>
                      <p className="text-xs text-slate-500">
                        {ROLE_LABELS[order.assignee.role]} · {order.assignee.email}
                      </p>
                    </>
                  ) : (
                    <p className="text-sm italic text-slate-400">Chưa phân công</p>
                  )}
                </div>

                {order.note && (
                  <div className="space-y-1 sm:col-span-2 border-t border-slate-200 pt-2.5">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                      Ghi chú
                    </p>
                    <p className="text-sm text-slate-700 whitespace-pre-wrap">{order.note}</p>
                  </div>
                )}
              </section>

              {/* Status transition controls */}
              {canUpdateStatus && (
                <section className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Cập nhật trạng thái
                    </h3>
                    <span className="text-[11px] text-slate-500">
                      Trạng thái hiện tại: <strong>{order.status}</strong>
                    </span>
                  </div>

                  {statusSuccess && (
                    <div className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{statusSuccess}</span>
                    </div>
                  )}

                  {statusError && (
                    <div
                      role="alert"
                      className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
                    >
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{statusError}</span>
                    </div>
                  )}

                  {isTerminal ? (
                    <p className="mt-2.5 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                      Đơn hàng đang ở trạng thái kết thúc (<strong>{order.status}</strong>) nên
                      không thể chuyển sang trạng thái khác.
                    </p>
                  ) : (
                    <>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {availableTransitions.map((option) => {
                          const isSelected = activeTargetStatus === option.targetStatus;
                          return (
                            <button
                              key={option.targetStatus}
                              type="button"
                              onClick={() => handleOpenTransition(option)}
                              disabled={isUpdatingStatus}
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors disabled:opacity-50',
                                option.buttonClassName,
                                isSelected && 'ring-2 ring-slate-900/15',
                              )}
                            >
                              <span>
                                {option.buttonLabel} ({option.targetStatus})
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {selectedTransition && (
                        <form
                          onSubmit={handleStatusSubmit}
                          className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-xs font-semibold text-slate-900">
                                {order.status} → {selectedTransition.targetStatus}
                              </p>
                              <p className="mt-0.5 text-xs text-slate-600">
                                {selectedTransition.description}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setActiveTargetStatus(null)}
                              disabled={isUpdatingStatus}
                              className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                              aria-label="Hủy thao tác chuyển trạng thái"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>

                          {selectedTransition.requiresFailedReason && (
                            <div>
                              <label
                                htmlFor="do-failed-reason"
                                className="mb-1 block text-xs font-medium text-slate-700"
                              >
                                Lý do thất bại <span className="text-rose-500">*</span>
                              </label>
                              <textarea
                                id="do-failed-reason"
                                rows={2}
                                maxLength={1000}
                                value={failedReason}
                                onChange={(event) => setFailedReason(event.target.value)}
                                disabled={isUpdatingStatus}
                                placeholder="VD: Khách không nghe máy, sai địa chỉ giao hàng..."
                                className="w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                              />
                            </div>
                          )}

                          {selectedTransition.supportsRestock && (
                            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
                              <input
                                type="checkbox"
                                checked={restock}
                                onChange={(event) => setRestock(event.target.checked)}
                                disabled={isUpdatingStatus}
                                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                              />
                              <span>
                                <span className="font-medium text-slate-900">
                                  Hoàn hàng về kho (restock)
                                </span>
                                <span className="block text-[11px] text-slate-500">
                                  Cộng lại số lượng vào tồn thực tế của các lô tương ứng và ghi sổ
                                  cái RETURN.
                                </span>
                              </span>
                            </label>
                          )}

                          <div>
                            <label
                              htmlFor="do-status-note"
                              className="mb-1 block text-xs font-medium text-slate-700"
                            >
                              Ghi chú (tùy chọn)
                            </label>
                            <input
                              id="do-status-note"
                              type="text"
                              maxLength={1000}
                              value={statusNote}
                              onChange={(event) => setStatusNote(event.target.value)}
                              disabled={isUpdatingStatus}
                              placeholder="Ghi chú thêm cho lịch sử trạng thái..."
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                            />
                          </div>

                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveTargetStatus(null)}
                              disabled={isUpdatingStatus}
                              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              Hủy
                            </button>
                            <button
                              type="submit"
                              disabled={isUpdatingStatus}
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-60',
                                selectedTransition.confirmClassName,
                              )}
                            >
                              {isUpdatingStatus && (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              )}
                              <span>{selectedTransition.confirmLabel}</span>
                            </button>
                          </div>
                        </form>
                      )}
                    </>
                  )}
                </section>
              )}

              {/* Assign user section (ADMIN / WAREHOUSE_MANAGER, non-terminal orders) */}
              {canAssign && !isTerminal && (
                <section className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <UserCheck className="h-4 w-4 text-slate-500" aria-hidden="true" />
                      <h3 className="text-sm font-semibold text-slate-900">
                        Gán nhân viên phụ trách
                      </h3>
                    </div>

                    {currentUser && order.assignedTo !== currentUser.id && (
                      <button
                        type="button"
                        onClick={() => void handleAssignToMe()}
                        disabled={isAssigning}
                        className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-50"
                      >
                        Tự gán cho tôi
                      </button>
                    )}
                  </div>

                  {!isAdmin && (
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      Chọn nhanh từ danh sách nhân viên đã xuất hiện trên các đơn thuộc chi nhánh, tự
                      gán cho chính mình, hoặc nhập UUID nhân viên trực tiếp.
                    </p>
                  )}

                  {usersLoadError && (
                    <p className="mt-2 text-xs text-rose-600">{usersLoadError}</p>
                  )}

                  {assignSuccess && (
                    <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{assignSuccess}</span>
                    </div>
                  )}

                  {assignError && (
                    <div
                      role="alert"
                      className="mt-2.5 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
                    >
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{assignError}</span>
                    </div>
                  )}

                  <form onSubmit={handleAssignSubmit} className="mt-3 space-y-2.5">
                    {!isAdmin && (
                      <div className="flex items-center gap-3 text-xs">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
                          <input
                            type="radio"
                            name="assignMode"
                            checked={!useManualUuid}
                            onChange={() => setUseManualUuid(false)}
                            className="text-blue-600 focus:ring-blue-500"
                          />
                          Chọn từ danh sách
                        </label>
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
                          <input
                            type="radio"
                            name="assignMode"
                            checked={useManualUuid}
                            onChange={() => setUseManualUuid(true)}
                            className="text-blue-600 focus:ring-blue-500"
                          />
                          Nhập UUID trực tiếp
                        </label>
                      </div>
                    )}

                    <div className="flex flex-col gap-2 sm:flex-row">
                      {useManualUuid ? (
                        <input
                          type="text"
                          value={manualAssigneeUuid}
                          onChange={(event) => setManualAssigneeUuid(event.target.value)}
                          disabled={isAssigning}
                          placeholder="VD: 550e8400-e29b-41d4-a716-446655440000"
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                        />
                      ) : (
                        <select
                          value={selectedAssigneeId}
                          onChange={(event) => setSelectedAssigneeId(event.target.value)}
                          disabled={isAssigning || isLoadingUsers}
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100"
                        >
                          <option value="">
                            {isLoadingUsers
                              ? 'Đang tải danh sách nhân viên...'
                              : '-- Chọn nhân viên phụ trách --'}
                          </option>
                          {assigneeOptions.map((member) => (
                            <option key={member.id} value={member.id}>
                              {member.fullName} ({ROLE_LABELS[member.role]}) — {member.email}
                            </option>
                          ))}
                        </select>
                      )}

                      <button
                        type="submit"
                        disabled={isAssigning}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
                      >
                        {isAssigning && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        )}
                        <span>Lưu phân công</span>
                      </button>
                    </div>
                  </form>
                </section>
              )}

              {/* Order items */}
              <section className="rounded-xl border border-slate-200 bg-white">
                <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                  <div className="flex items-center gap-1.5">
                    <Package className="h-4 w-4 text-slate-500" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Sản phẩm & Lô phân bổ ({order.items.length} dòng)
                    </h3>
                  </div>
                  <span className="text-xs font-medium text-slate-600">
                    Tổng SL: <strong className="text-slate-900">{formatNumber(order.totalQuantity)}</strong>
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px] text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">Sản phẩm</th>
                        <th className="px-4 py-2.5">Mã lô</th>
                        <th className="px-4 py-2.5">Hạn sử dụng</th>
                        <th className="px-4 py-2.5 text-right">Số lượng</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {order.items.map((item) => (
                        <tr key={item.id}>
                          <td className="px-4 py-2.5">
                            <p className="font-medium text-slate-900">{item.product.name}</p>
                            <p className="text-[11px] text-slate-500">{item.product.sku}</p>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-700">
                            {item.batch.batchNumber}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">
                            {formatDateOnly(item.batch.expiredAt)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold text-slate-900">
                            {formatNumber(item.quantity)} {item.product.unit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Status history timeline */}
              <section className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="mb-3 flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Lịch sử trạng thái ({order.statusHistories.length})
                  </h3>
                </div>

                {order.statusHistories.length === 0 ? (
                  <p className="text-xs text-slate-500">Chưa có lịch sử chuyển trạng thái.</p>
                ) : (
                  <ol className="relative space-y-4 border-l border-slate-200 pl-5">
                    {order.statusHistories.map((entry, idx) => {
                      const dotColor = DELIVERY_STATUS_META[entry.toStatus].dotClassName;
                      const isLatest = idx === order.statusHistories.length - 1;
                      return (
                        <li key={entry.id} className="relative">
                          <span
                            className={cn(
                              'absolute -left-[25px] top-1 h-2.5 w-2.5 rounded-full ring-4 ring-white',
                              dotColor,
                              isLatest && 'scale-110',
                            )}
                            aria-hidden="true"
                          />
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            {entry.fromStatus ? (
                              <>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                                  {entry.fromStatus}
                                </span>
                                <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                              </>
                            ) : (
                              <span className="text-[11px] text-slate-500">Khởi tạo:</span>
                            )}
                            <DeliveryStatusBadge status={entry.toStatus} showCode />
                          </div>

                          <p className="mt-1 text-xs text-slate-600">
                            <span className="font-medium text-slate-800">
                              {entry.changer.fullName}
                            </span>{' '}
                            ({ROLE_LABELS[entry.changer.role]}) · {formatDateTime(entry.createdAt)}
                          </p>

                          {entry.note && (
                            <p className="mt-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 whitespace-pre-wrap">
                              {entry.note}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
