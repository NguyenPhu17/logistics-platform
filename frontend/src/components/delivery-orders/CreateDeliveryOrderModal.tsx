import { AlertCircle, Loader2, Plus, Trash2, Truck, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { deliveryOrdersApi, getApiErrorMessage, inventoryApi } from '../../api';
import {
  formatDateOnly,
  formatNumber,
  getDaysUntilDate,
} from '../inventory/inventoryUtils';
import type {
  AuthUser,
  BatchItem,
  BranchItem,
  DeliveryOrderDetail,
  ProductItem,
} from '../../types';

interface OrderItemDraft {
  key: string;
  productId: string;
  batchId: string;
  quantity: string;
}

interface CreateDeliveryOrderModalProps {
  open: boolean;
  currentUser: AuthUser | null;
  branches: BranchItem[];
  products: ProductItem[];
  onClose: () => void;
  onSuccess: (order: DeliveryOrderDetail) => void;
}

function createEmptyItemRow(key: string): OrderItemDraft {
  return {
    key,
    productId: '',
    batchId: '',
    quantity: '1',
  };
}

function isBatchEligible(batch: BatchItem): boolean {
  const available = batch.quantityOnHand - batch.quantityReserved;
  if (available <= 0) {
    return false;
  }
  const daysLeft = getDaysUntilDate(batch.expiredAt);
  if (daysLeft !== null && daysLeft < 0) {
    return false;
  }
  return true;
}

export function CreateDeliveryOrderModal({
  open,
  currentUser,
  branches,
  products,
  onClose,
  onSuccess,
}: CreateDeliveryOrderModalProps) {
  const isAdmin = currentUser?.role === 'ADMIN';
  const activeBranches = useMemo(() => branches.filter((b) => b.isActive), [branches]);
  const activeProducts = useMemo(() => products.filter((p) => p.isActive), [products]);

  const rowKeyRef = useRef(1);
  const nextRowKey = () => {
    rowKeyRef.current += 1;
    return `row-${rowKeyRef.current}`;
  };

  const [branchId, setBranchId] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [note, setNote] = useState('');
  const [items, setItems] = useState<OrderItemDraft[]>(() => [createEmptyItemRow('row-1')]);

  const [batchesCache, setBatchesCache] = useState<Record<string, BatchItem[]>>({});
  const [loadingBatchKeys, setLoadingBatchKeys] = useState<Record<string, boolean>>({});
  const [batchLoadErrors, setBatchLoadErrors] = useState<Record<string, string>>({});

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const requestedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!open) {
      return;
    }

    const defaultBranch = isAdmin
      ? (activeBranches[0]?.id ?? '')
      : (currentUser?.branchId ?? '');

    rowKeyRef.current = 1;
    setBranchId(defaultBranch);
    setRecipientName('');
    setRecipientPhone('');
    setDeliveryAddress('');
    setNote('');
    setItems([createEmptyItemRow('row-1')]);
    setBatchesCache({});
    setLoadingBatchKeys({});
    setBatchLoadErrors({});
    setErrorMessage(null);
    setIsSubmitting(false);
    requestedKeysRef.current.clear();
  }, [open, isAdmin, activeBranches, currentUser?.branchId]);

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

  const loadBatchesForProduct = useCallback(async (targetBranchId: string, productId: string) => {
    if (!targetBranchId || !productId) {
      return;
    }
    const cacheKey = `${targetBranchId}:${productId}`;
    if (requestedKeysRef.current.has(cacheKey)) {
      return;
    }

    requestedKeysRef.current.add(cacheKey);
    setLoadingBatchKeys((prev) => ({ ...prev, [cacheKey]: true }));
    setBatchLoadErrors((prev) => {
      const next = { ...prev };
      delete next[cacheKey];
      return next;
    });

    try {
      const response = await inventoryApi.listBatches({
        branchId: targetBranchId,
        productId,
        inStockOnly: true,
        limit: 100,
      });
      const eligible = response.data
        .filter(isBatchEligible)
        .sort((a, b) => a.expiredAt.localeCompare(b.expiredAt));
      setBatchesCache((prev) => ({ ...prev, [cacheKey]: eligible }));
    } catch (error) {
      requestedKeysRef.current.delete(cacheKey);
      setBatchLoadErrors((prev) => ({
        ...prev,
        [cacheKey]: getApiErrorMessage(error, 'Không thể tải danh sách lô hàng khả dụng.'),
      }));
    } finally {
      setLoadingBatchKeys((prev) => ({ ...prev, [cacheKey]: false }));
    }
  }, []);

  if (!open) {
    return null;
  }

  const handleBranchChange = (nextBranchId: string) => {
    setBranchId(nextBranchId);
    setItems((prev) => prev.map((item) => ({ ...item, batchId: '' })));
    setErrorMessage(null);
    if (nextBranchId) {
      items.forEach((item) => {
        if (item.productId) {
          void loadBatchesForProduct(nextBranchId, item.productId);
        }
      });
    }
  };

  const handleProductChange = (rowKey: string, nextProductId: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.key === rowKey ? { ...item, productId: nextProductId, batchId: '' } : item,
      ),
    );
    setErrorMessage(null);
    if (branchId && nextProductId) {
      void loadBatchesForProduct(branchId, nextProductId);
    }
  };

  const handleBatchChange = (rowKey: string, nextBatchId: string) => {
    setItems((prev) =>
      prev.map((item) => (item.key === rowKey ? { ...item, batchId: nextBatchId } : item)),
    );
    setErrorMessage(null);
  };

  const handleQuantityChange = (rowKey: string, value: string) => {
    setItems((prev) =>
      prev.map((item) => (item.key === rowKey ? { ...item, quantity: value } : item)),
    );
    setErrorMessage(null);
  };

  const handleAddRow = () => {
    setItems((prev) => [...prev, createEmptyItemRow(nextRowKey())]);
  };

  const handleRemoveRow = (rowKey: string) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((item) => item.key !== rowKey) : prev));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!branchId) {
      setErrorMessage('Vui lòng chọn chi nhánh tạo đơn.');
      return;
    }

    const trimmedName = recipientName.trim();
    const trimmedPhone = recipientPhone.trim();
    const trimmedAddress = deliveryAddress.trim();
    const trimmedNote = note.trim();

    if (!trimmedName) {
      setErrorMessage('Vui lòng nhập tên người nhận.');
      return;
    }
    if (trimmedName.length > 150) {
      setErrorMessage('Tên người nhận không được vượt quá 150 ký tự.');
      return;
    }
    if (!trimmedPhone) {
      setErrorMessage('Vui lòng nhập số điện thoại người nhận.');
      return;
    }
    if (trimmedPhone.length > 20) {
      setErrorMessage('Số điện thoại không được vượt quá 20 ký tự.');
      return;
    }
    if (!trimmedAddress) {
      setErrorMessage('Vui lòng nhập địa chỉ giao hàng.');
      return;
    }
    if (trimmedAddress.length > 1000) {
      setErrorMessage('Địa chỉ giao hàng không được vượt quá 1000 ký tự.');
      return;
    }
    if (trimmedNote.length > 1000) {
      setErrorMessage('Ghi chú không được vượt quá 1000 ký tự.');
      return;
    }

    if (items.length === 0) {
      setErrorMessage('Đơn giao hàng cần ít nhất 1 dòng sản phẩm.');
      return;
    }

    const payloadItems: { productId: string; batchId?: string; quantity: number }[] = [];
    const seenBatchIds = new Set<string>();

    for (let index = 0; index < items.length; index += 1) {
      const row = items[index];
      const rowNumber = index + 1;

      if (!row.productId) {
        setErrorMessage(`Dòng ${rowNumber}: Vui lòng chọn sản phẩm.`);
        return;
      }

      const qty = Number(row.quantity);
      if (!Number.isInteger(qty) || qty < 1) {
        setErrorMessage(`Dòng ${rowNumber}: Số lượng phải là số nguyên lớn hơn hoặc bằng 1.`);
        return;
      }

      if (row.batchId) {
        if (seenBatchIds.has(row.batchId)) {
          setErrorMessage(
            `Dòng ${rowNumber}: Lô hàng đã được chọn ở dòng khác. Vui lòng gộp số lượng hoặc chọn lô khác.`,
          );
          return;
        }
        seenBatchIds.add(row.batchId);

        const cacheKey = `${branchId}:${row.productId}`;
        const matchedBatch = batchesCache[cacheKey]?.find((b) => b.id === row.batchId);
        if (matchedBatch) {
          const available = matchedBatch.quantityOnHand - matchedBatch.quantityReserved;
          if (qty > available) {
            setErrorMessage(
              `Dòng ${rowNumber}: Số lượng yêu cầu (${formatNumber(qty)}) vượt quá tồn khả dụng của lô ${matchedBatch.batchNumber} (${formatNumber(available)}).`,
            );
            return;
          }
        }
      }

      payloadItems.push({
        productId: row.productId,
        ...(row.batchId ? { batchId: row.batchId } : {}),
        quantity: qty,
      });
    }

    setIsSubmitting(true);
    try {
      const created = await deliveryOrdersApi.createOrder({
        branchId,
        recipientName: trimmedName,
        recipientPhone: trimmedPhone,
        deliveryAddress: trimmedAddress,
        ...(trimmedNote ? { note: trimmedNote } : {}),
        items: payloadItems,
      });
      onSuccess(created);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Không thể tạo đơn giao hàng.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[1px]"
      onClick={() => {
        if (!isSubmitting) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-delivery-order-title"
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Truck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="create-delivery-order-title" className="text-base font-semibold text-slate-900">
                Tạo đơn giao hàng mới
              </h2>
              <p className="text-xs text-slate-500">
                Hệ thống sẽ giữ chỗ tồn kho tự động theo FEFO hoặc theo lô bạn chỉ định.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="do-branch"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Chi nhánh xuất hàng <span className="text-rose-500">*</span>
                </label>
                {isAdmin ? (
                  <select
                    id="do-branch"
                    value={branchId}
                    onChange={(event) => handleBranchChange(event.target.value)}
                    disabled={isSubmitting}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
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
                      : 'Chi nhánh của bạn'}
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="do-recipient-name"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Tên người nhận <span className="text-rose-500">*</span>
                </label>
                <input
                  id="do-recipient-name"
                  type="text"
                  maxLength={150}
                  value={recipientName}
                  onChange={(event) => setRecipientName(event.target.value)}
                  disabled={isSubmitting}
                  placeholder="Nguyễn Văn A"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="do-recipient-phone"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Số điện thoại <span className="text-rose-500">*</span>
                </label>
                <input
                  id="do-recipient-phone"
                  type="tel"
                  maxLength={20}
                  value={recipientPhone}
                  onChange={(event) => setRecipientPhone(event.target.value)}
                  disabled={isSubmitting}
                  placeholder="0901234567"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="do-address"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Địa chỉ giao hàng <span className="text-rose-500">*</span>
                </label>
                <textarea
                  id="do-address"
                  rows={2}
                  maxLength={1000}
                  value={deliveryAddress}
                  onChange={(event) => setDeliveryAddress(event.target.value)}
                  disabled={isSubmitting}
                  placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành phố..."
                  className="w-full resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="do-note"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Ghi chú đơn hàng
                </label>
                <textarea
                  id="do-note"
                  rows={2}
                  maxLength={1000}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  disabled={isSubmitting}
                  placeholder="Hướng dẫn giao hàng, giờ nhận mong muốn... (tùy chọn)"
                  className="w-full resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Danh sách sản phẩm <span className="text-rose-500">*</span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Chọn &ldquo;Tự động phân bổ FEFO&rdquo; để ưu tiên lô hết hạn sớm nhất, hoặc chọn đích danh một lô hàng còn tồn khả dụng.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleAddRow}
                  disabled={isSubmitting}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Thêm dòng</span>
                </button>
              </div>

              <div className="space-y-3">
                {items.map((row, index) => {
                  const cacheKey = branchId && row.productId ? `${branchId}:${row.productId}` : '';
                  const batches = cacheKey ? (batchesCache[cacheKey] ?? []) : [];
                  const isLoadingBatches = cacheKey ? Boolean(loadingBatchKeys[cacheKey]) : false;
                  const batchError = cacheKey ? batchLoadErrors[cacheKey] : undefined;
                  const selectedProduct = activeProducts.find((p) => p.id === row.productId);
                  const totalAvailable = batches.reduce(
                    (sum, batch) => sum + (batch.quantityOnHand - batch.quantityReserved),
                    0,
                  );

                  return (
                    <div
                      key={row.key}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                    >
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-start">
                        <div className="md:col-span-5">
                          <label className="mb-1 block text-[11px] font-medium text-slate-600">
                            Sản phẩm #{index + 1}
                          </label>
                          <select
                            value={row.productId}
                            onChange={(event) => handleProductChange(row.key, event.target.value)}
                            disabled={isSubmitting}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                          >
                            <option value="">-- Chọn sản phẩm --</option>
                            {activeProducts.map((product) => (
                              <option key={product.id} value={product.id}>
                                {product.sku} — {product.name} ({product.unit})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="md:col-span-5">
                          <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-600">
                            <span>Lô hàng</span>
                            {isLoadingBatches && (
                              <span className="inline-flex items-center gap-1 text-blue-600">
                                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                Đang tải lô...
                              </span>
                            )}
                          </label>
                          <select
                            value={row.batchId}
                            onChange={(event) => handleBatchChange(row.key, event.target.value)}
                            disabled={isSubmitting || !branchId || !row.productId || isLoadingBatches}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
                          >
                            <option value="">Tự động phân bổ FEFO</option>
                            {batches.map((batch) => {
                              const available = batch.quantityOnHand - batch.quantityReserved;
                              return (
                                <option key={batch.id} value={batch.id}>
                                  {batch.batchNumber} · HSD {formatDateOnly(batch.expiredAt)} · Khả dụng:{' '}
                                  {formatNumber(available)}
                                </option>
                              );
                            })}
                          </select>
                          {batchError ? (
                            <p className="mt-1 text-[11px] text-rose-600">{batchError}</p>
                          ) : (
                            branchId &&
                            row.productId &&
                            !isLoadingBatches && (
                              <p className="mt-1 text-[11px] text-slate-500">
                                {batches.length > 0 ? (
                                  <>
                                    {batches.length} lô khả dụng · Tổng khả dụng:{' '}
                                    <span className="font-semibold text-slate-700">
                                      {formatNumber(totalAvailable)}
                                      {selectedProduct ? ` ${selectedProduct.unit}` : ''}
                                    </span>
                                  </>
                                ) : (
                                  <span className="text-amber-700">
                                    Không có lô còn hạn khả dụng tại chi nhánh này.
                                  </span>
                                )}
                              </p>
                            )
                          )}
                        </div>

                        <div className="flex items-start gap-2 md:col-span-2">
                          <div className="min-w-0 flex-1">
                            <label className="mb-1 block text-[11px] font-medium text-slate-600">
                              Số lượng
                            </label>
                            <input
                              type="number"
                              min={1}
                              step={1}
                              value={row.quantity}
                              onChange={(event) => handleQuantityChange(row.key, event.target.value)}
                              disabled={isSubmitting}
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRemoveRow(row.key)}
                            disabled={isSubmitting || items.length <= 1}
                            title="Xóa dòng"
                            aria-label={`Xóa dòng ${index + 1}`}
                            className="mt-5 inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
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
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>Tạo đơn giao hàng</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
