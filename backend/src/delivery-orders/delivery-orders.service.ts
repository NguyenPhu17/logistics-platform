import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DeliveryStatus, Prisma, StockMovementType, UserRole } from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuthUser } from '../auth';
import { InventoryService } from '../inventory/inventory.service';
import { LockedBatchRow } from '../inventory/inventory.types';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryUpdatedAction, RealtimeService } from '../realtime';
import {
  ALLOWED_DELIVERY_TRANSITIONS,
  MOVEMENT_REFERENCE_TYPE_DELIVERY_ORDER,
  ORDER_CODE_MAX_RETRIES,
  ORDER_CODE_PREFIX,
  TERMINAL_DELIVERY_STATUSES,
} from './delivery-orders.constants';
import {
  DeliveryOrderDetail,
  DeliveryOrderSummary,
  DeliveryOrderUserSummary,
  DeliveryStatusHistoryItem,
  LockedDeliveryOrderRow,
  PaginatedResponse,
} from './delivery-orders.types';
import { AssignDeliveryOrderDto } from './dto/assign-delivery-order.dto';
import { CreateDeliveryOrderDto } from './dto/create-delivery-order.dto';
import { QueryDeliveryAssigneesDto } from './dto/query-delivery-assignees.dto';
import { QueryDeliveryOrdersDto } from './dto/query-delivery-orders.dto';
import { UpdateDeliveryOrderStatusDto } from './dto/update-delivery-order-status.dto';

interface CandidateBatchIdRow {
  id: string;
}

interface AllocationEntry {
  productId: string;
  batchId: string;
  quantity: number;
}

const USER_SUMMARY_SELECT = {
  id: true,
  fullName: true,
  email: true,
  role: true,
} as const;

const BRANCH_SUMMARY_SELECT = {
  id: true,
  code: true,
  name: true,
} as const;

const DELIVERY_ORDER_LIST_INCLUDE = {
  branch: { select: BRANCH_SUMMARY_SELECT },
  assignee: { select: USER_SUMMARY_SELECT },
  creator: { select: USER_SUMMARY_SELECT },
  items: { select: { quantity: true } },
} as const;

const DELIVERY_ORDER_DETAIL_INCLUDE = {
  branch: { select: BRANCH_SUMMARY_SELECT },
  assignee: { select: USER_SUMMARY_SELECT },
  creator: { select: USER_SUMMARY_SELECT },
  items: {
    include: {
      product: {
        select: {
          id: true,
          sku: true,
          name: true,
          unit: true,
        },
      },
      batch: {
        select: {
          id: true,
          batchNumber: true,
          expiredAt: true,
          quantityOnHand: true,
          quantityReserved: true,
        },
      },
    },
    orderBy: { batchId: 'asc' },
  },
  statusHistories: {
    include: {
      changer: { select: USER_SUMMARY_SELECT },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.DeliveryOrderInclude;

const HISTORY_INCLUDE = {
  changer: { select: USER_SUMMARY_SELECT },
} as const;

type DeliveryOrderListRecord = Prisma.DeliveryOrderGetPayload<{
  include: typeof DELIVERY_ORDER_LIST_INCLUDE;
}>;
type DeliveryOrderDetailRecord = Prisma.DeliveryOrderGetPayload<{
  include: typeof DELIVERY_ORDER_DETAIL_INCLUDE;
}>;
type DeliveryStatusHistoryRecord = Prisma.DeliveryStatusHistoryGetPayload<{
  include: typeof HISTORY_INCLUDE;
}>;

@Injectable()
export class DeliveryOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventoryService: InventoryService,
    private readonly realtimeService: RealtimeService,
  ) {}

  async findAll(
    query: QueryDeliveryOrdersDto,
    currentUser: AuthUser,
  ): Promise<PaginatedResponse<DeliveryOrderSummary>> {
    const effectiveBranchId = this.resolveScopedBranchId(currentUser, query.branchId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.DeliveryOrderWhereInput = {};
    if (effectiveBranchId) {
      where.branchId = effectiveBranchId;
    }
    if (query.status) {
      where.status = query.status;
    }
    if (query.assignedTo) {
      where.assignedTo = query.assignedTo;
    }

    const search = query.search?.trim();
    if (search) {
      where.OR = [
        { orderCode: { contains: search, mode: 'insensitive' } },
        { recipientName: { contains: search, mode: 'insensitive' } },
        { recipientPhone: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [rows, total] = await Promise.all([
      this.prisma.deliveryOrder.findMany({
        where,
        include: DELIVERY_ORDER_LIST_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.deliveryOrder.count({ where }),
    ]);

    return {
      data: rows.map((row) => this.mapOrderSummary(row)),
      total,
      page,
      limit,
    };
  }

  async listAssignees(
    query: QueryDeliveryAssigneesDto,
    currentUser: AuthUser,
  ): Promise<DeliveryOrderUserSummary[]> {
    const effectiveBranchId = this.resolveScopedBranchId(currentUser, query.branchId);

    const where: Prisma.UserWhereInput = {
      isActive: true,
    };
    if (effectiveBranchId) {
      where.branchId = effectiveBranchId;
    }

    return this.prisma.user.findMany({
      where,
      select: USER_SUMMARY_SELECT,
      orderBy: { fullName: 'asc' },
    });
  }

  async findById(id: string, currentUser: AuthUser): Promise<DeliveryOrderDetail> {
    const order = await this.prisma.deliveryOrder.findUnique({
      where: { id },
      include: DELIVERY_ORDER_DETAIL_INCLUDE,
    });

    if (!order) {
      throw new NotFoundException('Delivery order not found');
    }

    this.assertBranchAccess(currentUser, order.branchId);
    return this.mapOrderDetail(order);
  }

  async getHistory(id: string, currentUser: AuthUser): Promise<DeliveryStatusHistoryItem[]> {
    const order = await this.prisma.deliveryOrder.findUnique({
      where: { id },
      select: { id: true, branchId: true },
    });

    if (!order) {
      throw new NotFoundException('Delivery order not found');
    }

    this.assertBranchAccess(currentUser, order.branchId);

    const histories = await this.prisma.deliveryStatusHistory.findMany({
      where: { deliveryOrderId: id },
      include: HISTORY_INCLUDE,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    return histories.map((item) => this.mapHistoryItem(item));
  }

  async create(
    dto: CreateDeliveryOrderDto,
    currentUser: AuthUser,
  ): Promise<DeliveryOrderDetail> {
    const branchId = this.resolveRequiredBranchId(currentUser, dto.branchId);
    const todayStr = this.formatDateOnly(this.getUtcToday());
    const note = dto.note?.trim() || null;

    let createdOrder: DeliveryOrderDetail | null = null;

    for (let attempt = 1; attempt <= ORDER_CODE_MAX_RETRIES; attempt += 1) {
      const orderCode = this.generateOrderCode();
      try {
        createdOrder = await this.prisma.$transaction(async (tx) => {
          const branch = await tx.branch.findUnique({
            where: { id: branchId },
            select: { id: true, isActive: true },
          });

          if (!branch) {
            throw new NotFoundException('Branch not found');
          }
          if (!branch.isActive) {
            throw new BadRequestException('Branch is inactive');
          }

          const uniqueProductIds = Array.from(new Set(dto.items.map((item) => item.productId)));
          const products = await tx.product.findMany({
            where: { id: { in: uniqueProductIds } },
            select: { id: true, sku: true, isActive: true },
          });
          const productById = new Map(products.map((product) => [product.id, product]));

          for (const productId of uniqueProductIds) {
            const product = productById.get(productId);
            if (!product) {
              throw new NotFoundException(`Product not found: ${productId}`);
            }
            if (!product.isActive) {
              throw new BadRequestException(`Product is inactive: ${product.sku}`);
            }
          }

          const explicitItems = dto.items.filter((item) => item.batchId !== undefined);
          const fefoItems = dto.items.filter((item) => item.batchId === undefined);

          const explicitBatchIds = Array.from(
            new Set(explicitItems.map((item) => item.batchId!)),
          );
          const fefoQtyByProduct = new Map<string, number>();
          for (const item of fefoItems) {
            fefoQtyByProduct.set(
              item.productId,
              (fefoQtyByProduct.get(item.productId) ?? 0) + item.quantity,
            );
          }

          let candidateFefoIds: string[] = [];
          if (fefoQtyByProduct.size > 0) {
            const fefoProductIds = Array.from(fefoQtyByProduct.keys());
            const candidates = await tx.$queryRaw<CandidateBatchIdRow[]>(Prisma.sql`
              SELECT "id"
              FROM "product_batches"
              WHERE "branch_id" = ${branchId}::uuid
                AND "product_id" = ANY(${fefoProductIds}::uuid[])
                AND "expired_at" >= CURRENT_DATE
                AND "quantity_on_hand" > "quantity_reserved"
              ORDER BY "expired_at" ASC, "id" ASC
            `);
            candidateFefoIds = candidates.map((row) => row.id);
          }

          const batchIdsToLock = Array.from(
            new Set([...explicitBatchIds, ...candidateFefoIds]),
          ).sort((a, b) => a.localeCompare(b));

          if (batchIdsToLock.length === 0) {
            throw new ConflictException('Insufficient available non-expired stock');
          }

          const lockedBatches = await tx.$queryRaw<LockedBatchRow[]>(Prisma.sql`
            SELECT
              "id",
              "branch_id",
              "product_id",
              "batch_number",
              "manufactured_at",
              "expired_at",
              "quantity_on_hand",
              "quantity_reserved",
              "version"
            FROM "product_batches"
            WHERE "id" = ANY(${batchIdsToLock}::uuid[])
            ORDER BY "id" ASC
            FOR UPDATE
          `);

          const lockedById = new Map(lockedBatches.map((batch) => [batch.id, batch]));
          const remainingAvailable = new Map<string, number>();
          for (const batch of lockedBatches) {
            remainingAvailable.set(batch.id, batch.quantity_on_hand - batch.quantity_reserved);
          }

          const allocationByBatchId = new Map<string, AllocationEntry>();

          for (const item of explicitItems) {
            const batchId = item.batchId!;
            const batch = lockedById.get(batchId);
            if (!batch) {
              throw new NotFoundException(`Batch not found: ${batchId}`);
            }
            if (batch.branch_id !== branchId) {
              throw new ForbiddenException(
                `Batch "${batch.batch_number}" does not belong to the specified branch`,
              );
            }
            if (batch.product_id !== item.productId) {
              throw new BadRequestException(
                `Batch "${batch.batch_number}" does not match the specified product`,
              );
            }

            const expiredAtStr = this.formatDateOnly(batch.expired_at);
            if (expiredAtStr < todayStr) {
              throw new ConflictException(
                `Batch "${batch.batch_number}" has expired (${expiredAtStr}) and cannot be allocated`,
              );
            }

            const available = remainingAvailable.get(batchId) ?? 0;
            if (available < item.quantity) {
              throw new ConflictException(
                `Insufficient available stock in batch "${batch.batch_number}" (available: ${available}, requested: ${item.quantity})`,
              );
            }

            remainingAvailable.set(batchId, available - item.quantity);
            const existing = allocationByBatchId.get(batchId);
            if (existing) {
              existing.quantity += item.quantity;
            } else {
              allocationByBatchId.set(batchId, {
                productId: item.productId,
                batchId,
                quantity: item.quantity,
              });
            }
          }

          for (const [productId, requestedQty] of fefoQtyByProduct.entries()) {
            const eligibleBatches = lockedBatches
              .filter((batch) => {
                const expiredAtStr = this.formatDateOnly(batch.expired_at);
                const available = remainingAvailable.get(batch.id) ?? 0;
                return (
                  batch.branch_id === branchId &&
                  batch.product_id === productId &&
                  expiredAtStr >= todayStr &&
                  available > 0
                );
              })
              .sort((a, b) => {
                const expA = this.formatDateOnly(a.expired_at);
                const expB = this.formatDateOnly(b.expired_at);
                if (expA !== expB) {
                  return expA.localeCompare(expB);
                }
                return a.id.localeCompare(b.id);
              });

            const totalAvailable = eligibleBatches.reduce(
              (sum, batch) => sum + (remainingAvailable.get(batch.id) ?? 0),
              0,
            );

            if (totalAvailable < requestedQty) {
              const sku = productById.get(productId)?.sku ?? productId;
              throw new ConflictException(
                `Insufficient available non-expired stock for product "${sku}" (available: ${totalAvailable}, requested: ${requestedQty})`,
              );
            }

            let remaining = requestedQty;
            for (const batch of eligibleBatches) {
              if (remaining === 0) {
                break;
              }
              const available = remainingAvailable.get(batch.id) ?? 0;
              if (available <= 0) {
                continue;
              }
              const allocatedQty = Math.min(available, remaining);
              remainingAvailable.set(batch.id, available - allocatedQty);

              const existing = allocationByBatchId.get(batch.id);
              if (existing) {
                existing.quantity += allocatedQty;
              } else {
                allocationByBatchId.set(batch.id, {
                  productId,
                  batchId: batch.id,
                  quantity: allocatedQty,
                });
              }

              remaining -= allocatedQty;
            }
          }

          const allocations = Array.from(allocationByBatchId.values()).sort((a, b) =>
            a.batchId.localeCompare(b.batchId),
          );

          for (const alloc of allocations) {
            const batch = lockedById.get(alloc.batchId)!;
            await tx.productBatch.update({
              where: { id: alloc.batchId },
              data: {
                quantityReserved: batch.quantity_reserved + alloc.quantity,
                version: { increment: 1 },
              },
            });
          }

          const order = await tx.deliveryOrder.create({
            data: {
              orderCode,
              branchId,
              status: DeliveryStatus.PENDING,
              recipientName: dto.recipientName.trim(),
              recipientPhone: dto.recipientPhone.trim(),
              deliveryAddress: dto.deliveryAddress.trim(),
              note,
              createdBy: currentUser.id,
              version: 1,
              items: {
                create: allocations.map((alloc) => ({
                  productId: alloc.productId,
                  batchId: alloc.batchId,
                  quantity: alloc.quantity,
                })),
              },
              statusHistories: {
                create: {
                  fromStatus: null,
                  toStatus: DeliveryStatus.PENDING,
                  changedBy: currentUser.id,
                  note,
                },
              },
            },
            include: DELIVERY_ORDER_DETAIL_INCLUDE,
          });

          return this.mapOrderDetail(order);
        });
        break;
      } catch (error) {
        if (this.isOrderCodeUniqueError(error)) {
          if (attempt < ORDER_CODE_MAX_RETRIES) {
            continue;
          }
          throw new ConflictException(
            'Unable to generate a unique delivery order code, please retry',
          );
        }
        throw error;
      }
    }

    if (!createdOrder) {
      throw new ConflictException('Unable to create delivery order, please retry');
    }

    await this.inventoryService.invalidateBranchSummaryCache(branchId);
    this.realtimeService.emitDeliveryCreated({
      orderId: createdOrder.id,
      orderCode: createdOrder.orderCode,
      branchId: createdOrder.branchId,
      status: createdOrder.status,
      createdBy: createdOrder.createdBy,
      createdAt: createdOrder.createdAt,
    });
    this.realtimeService.emitInventoryUpdated({
      branchId: createdOrder.branchId,
      action: 'ORDER_RESERVE',
      reason: `Stock reserved for delivery order ${createdOrder.orderCode}`,
      productIds: Array.from(new Set(createdOrder.items.map((item) => item.productId))),
      batchIds: Array.from(new Set(createdOrder.items.map((item) => item.batchId))),
      updatedBy: currentUser.id,
      updatedAt: createdOrder.updatedAt,
      referenceId: createdOrder.id,
    });
    return createdOrder;
  }

  async assign(
    id: string,
    dto: AssignDeliveryOrderDto,
    currentUser: AuthUser,
  ): Promise<DeliveryOrderDetail> {
    return this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<LockedDeliveryOrderRow[]>(Prisma.sql`
        SELECT "id", "order_code", "branch_id", "status", "failed_reason", "version"
        FROM "delivery_orders"
        WHERE "id" = ${id}::uuid
        FOR UPDATE
      `);

      if (lockedRows.length === 0) {
        throw new NotFoundException('Delivery order not found');
      }

      const lockedOrder = lockedRows[0];
      this.assertBranchAccess(currentUser, lockedOrder.branch_id);

      if (TERMINAL_DELIVERY_STATUSES.has(lockedOrder.status)) {
        throw new ConflictException(
          `Cannot assign delivery order in terminal status ${lockedOrder.status}`,
        );
      }

      const assignee = await tx.user.findUnique({
        where: { id: dto.assignedTo },
        select: { id: true, role: true, branchId: true, isActive: true },
      });

      if (!assignee) {
        throw new NotFoundException('Assignee user not found');
      }
      if (!assignee.isActive) {
        throw new BadRequestException('Assignee user is inactive');
      }
      if (assignee.role !== UserRole.ADMIN && assignee.branchId !== lockedOrder.branch_id) {
        throw new BadRequestException(
          'Assignee must belong to the same branch as the delivery order',
        );
      }

      const updateResult = await tx.deliveryOrder.updateMany({
        where: { id, version: lockedOrder.version },
        data: {
          assignedTo: assignee.id,
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new ConflictException('Delivery order was concurrently modified, please retry');
      }

      const updated = await tx.deliveryOrder.findUnique({
        where: { id },
        include: DELIVERY_ORDER_DETAIL_INCLUDE,
      });

      if (!updated) {
        throw new NotFoundException('Delivery order not found');
      }

      return this.mapOrderDetail(updated);
    });
  }

  async updateStatus(
    id: string,
    dto: UpdateDeliveryOrderStatusDto,
    currentUser: AuthUser,
  ): Promise<DeliveryOrderDetail> {
    const result = await this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<LockedDeliveryOrderRow[]>(Prisma.sql`
        SELECT "id", "order_code", "branch_id", "status", "failed_reason", "version"
        FROM "delivery_orders"
        WHERE "id" = ${id}::uuid
        FOR UPDATE
      `);

      if (lockedRows.length === 0) {
        throw new NotFoundException('Delivery order not found');
      }

      const lockedOrder = lockedRows[0];
      this.assertBranchAccess(currentUser, lockedOrder.branch_id);

      if (dto.version !== undefined && dto.version !== lockedOrder.version) {
        throw new ConflictException(
          `Delivery order version conflict (expected: ${dto.version}, current: ${lockedOrder.version})`,
        );
      }

      const fromStatus = lockedOrder.status;
      const toStatus = dto.status;
      const allowedTargets = ALLOWED_DELIVERY_TRANSITIONS[fromStatus];

      if (!allowedTargets.includes(toStatus)) {
        throw new ConflictException(
          `Invalid delivery status transition from ${fromStatus} to ${toStatus}`,
        );
      }

      const failedReason = dto.failedReason?.trim() || null;
      if (toStatus === DeliveryStatus.FAILED && !failedReason) {
        throw new BadRequestException('failedReason is required when transitioning to FAILED');
      }

      const note = dto.note?.trim() || null;
      const shouldRestock =
        fromStatus === DeliveryStatus.SHIPPING && toStatus === DeliveryStatus.FAILED
          ? (dto.restock ?? true)
          : false;

      const needsInventoryUpdate =
        (fromStatus === DeliveryStatus.PENDING && toStatus === DeliveryStatus.FAILED) ||
        (fromStatus === DeliveryStatus.PICKING && toStatus === DeliveryStatus.FAILED) ||
        (fromStatus === DeliveryStatus.PICKING && toStatus === DeliveryStatus.SHIPPING) ||
        (fromStatus === DeliveryStatus.SHIPPING &&
          toStatus === DeliveryStatus.FAILED &&
          shouldRestock);

      let inventoryChanged = false;
      let inventoryAction: InventoryUpdatedAction | null = null;
      const affectedProductIds = new Set<string>();
      const affectedBatchIds = new Set<string>();

      if (needsInventoryUpdate) {
        const items = await tx.deliveryOrderItem.findMany({
          where: { deliveryOrderId: id },
          select: { id: true, productId: true, batchId: true, quantity: true },
          orderBy: { batchId: 'asc' },
        });

        if (items.length > 0) {
          const batchIds = Array.from(new Set(items.map((item) => item.batchId))).sort((a, b) =>
            a.localeCompare(b),
          );

          const lockedBatches = await tx.$queryRaw<LockedBatchRow[]>(Prisma.sql`
            SELECT
              "id",
              "branch_id",
              "product_id",
              "batch_number",
              "manufactured_at",
              "expired_at",
              "quantity_on_hand",
              "quantity_reserved",
              "version"
            FROM "product_batches"
            WHERE "id" = ANY(${batchIds}::uuid[])
            ORDER BY "id" ASC
            FOR UPDATE
          `);

          const batchById = new Map(lockedBatches.map((batch) => [batch.id, batch]));

          for (const item of items) {
            const batch = batchById.get(item.batchId);
            if (!batch) {
              throw new ConflictException(`Referenced batch not found: ${item.batchId}`);
            }

            if (toStatus === DeliveryStatus.FAILED && fromStatus !== DeliveryStatus.SHIPPING) {
              if (batch.quantity_reserved < item.quantity) {
                throw new ConflictException(
                  `Reserved quantity mismatch in batch "${batch.batch_number}" (reserved: ${batch.quantity_reserved}, release: ${item.quantity})`,
                );
              }

              await tx.productBatch.update({
                where: { id: batch.id },
                data: {
                  quantityReserved: batch.quantity_reserved - item.quantity,
                  version: { increment: 1 },
                },
              });
              inventoryChanged = true;
              inventoryAction = 'ORDER_RELEASE';
              affectedProductIds.add(item.productId);
              affectedBatchIds.add(batch.id);
            } else if (
              fromStatus === DeliveryStatus.PICKING &&
              toStatus === DeliveryStatus.SHIPPING
            ) {
              if (batch.quantity_reserved < item.quantity) {
                throw new ConflictException(
                  `Reserved quantity mismatch in batch "${batch.batch_number}" (reserved: ${batch.quantity_reserved}, export: ${item.quantity})`,
                );
              }
              if (batch.quantity_on_hand < item.quantity) {
                throw new ConflictException(
                  `Insufficient on-hand stock in batch "${batch.batch_number}" (on hand: ${batch.quantity_on_hand}, export: ${item.quantity})`,
                );
              }

              const balanceBefore = batch.quantity_on_hand;
              const balanceAfter = balanceBefore - item.quantity;

              await tx.productBatch.update({
                where: { id: batch.id },
                data: {
                  quantityOnHand: balanceAfter,
                  quantityReserved: batch.quantity_reserved - item.quantity,
                  version: { increment: 1 },
                },
              });

              await tx.stockMovement.create({
                data: {
                  branchId: lockedOrder.branch_id,
                  productId: item.productId,
                  batchId: batch.id,
                  type: StockMovementType.EXPORT,
                  quantityDelta: -item.quantity,
                  balanceBefore,
                  balanceAfter,
                  referenceType: MOVEMENT_REFERENCE_TYPE_DELIVERY_ORDER,
                  referenceId: lockedOrder.id,
                  note: note ?? `Export for delivery order ${lockedOrder.order_code}`,
                  createdBy: currentUser.id,
                },
              });
              inventoryChanged = true;
              inventoryAction = 'ORDER_EXPORT';
              affectedProductIds.add(item.productId);
              affectedBatchIds.add(batch.id);
            } else if (
              fromStatus === DeliveryStatus.SHIPPING &&
              toStatus === DeliveryStatus.FAILED &&
              shouldRestock
            ) {
              const balanceBefore = batch.quantity_on_hand;
              const balanceAfter = balanceBefore + item.quantity;

              await tx.productBatch.update({
                where: { id: batch.id },
                data: {
                  quantityOnHand: balanceAfter,
                  version: { increment: 1 },
                },
              });

              await tx.stockMovement.create({
                data: {
                  branchId: lockedOrder.branch_id,
                  productId: item.productId,
                  batchId: batch.id,
                  type: StockMovementType.RETURN,
                  quantityDelta: item.quantity,
                  balanceBefore,
                  balanceAfter,
                  referenceType: MOVEMENT_REFERENCE_TYPE_DELIVERY_ORDER,
                  referenceId: lockedOrder.id,
                  note:
                    note ??
                    failedReason ??
                    `Return from failed delivery order ${lockedOrder.order_code}`,
                  createdBy: currentUser.id,
                },
              });
              inventoryChanged = true;
              inventoryAction = 'ORDER_RETURN';
              affectedProductIds.add(item.productId);
              affectedBatchIds.add(batch.id);
            }
          }
        }
      }

      const updateResult = await tx.deliveryOrder.updateMany({
        where: { id, version: lockedOrder.version },
        data: {
          status: toStatus,
          failedReason:
            toStatus === DeliveryStatus.FAILED ? failedReason : lockedOrder.failed_reason,
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new ConflictException('Delivery order was concurrently modified, please retry');
      }

      const historyNote =
        toStatus === DeliveryStatus.FAILED ? (note ?? failedReason) : note;

      await tx.deliveryStatusHistory.create({
        data: {
          deliveryOrderId: id,
          fromStatus,
          toStatus,
          changedBy: currentUser.id,
          note: historyNote,
        },
      });

      const updatedOrder = await tx.deliveryOrder.findUnique({
        where: { id },
        include: DELIVERY_ORDER_DETAIL_INCLUDE,
      });

      if (!updatedOrder) {
        throw new NotFoundException('Delivery order not found');
      }

      return {
        order: this.mapOrderDetail(updatedOrder),
        fromStatus,
        toStatus,
        note,
        failedReason: toStatus === DeliveryStatus.FAILED ? failedReason : null,
        inventoryChanged,
        inventoryAction,
        affectedProductIds: Array.from(affectedProductIds),
        affectedBatchIds: Array.from(affectedBatchIds),
        branchId: lockedOrder.branch_id,
      };
    });

    if (result.inventoryChanged) {
      await this.inventoryService.invalidateBranchSummaryCache(result.branchId);
    }

    this.realtimeService.emitDeliveryStatusUpdated({
      orderId: result.order.id,
      orderCode: result.order.orderCode,
      branchId: result.order.branchId,
      fromStatus: result.fromStatus,
      toStatus: result.toStatus,
      changedBy: currentUser.id,
      updatedAt: result.order.updatedAt,
      note: result.note,
      failedReason: result.failedReason,
    });

    if (result.inventoryChanged && result.inventoryAction) {
      this.realtimeService.emitInventoryUpdated({
        branchId: result.branchId,
        action: result.inventoryAction,
        reason: `Inventory updated by delivery order ${result.order.orderCode} (${result.fromStatus} -> ${result.toStatus})`,
        productIds: result.affectedProductIds,
        batchIds: result.affectedBatchIds,
        updatedBy: currentUser.id,
        updatedAt: result.order.updatedAt,
        referenceId: result.order.id,
      });
    }

    return result.order;
  }

  private resolveScopedBranchId(
    currentUser: AuthUser,
    requestedBranchId?: string,
  ): string | null {
    if (currentUser.role === UserRole.ADMIN) {
      return requestedBranchId ?? null;
    }

    if (!currentUser.branchId) {
      throw new ForbiddenException('Non-admin account is missing branch assignment');
    }

    if (requestedBranchId && requestedBranchId !== currentUser.branchId) {
      throw new ForbiddenException('Access to this branch is forbidden');
    }

    return currentUser.branchId;
  }

  private resolveRequiredBranchId(
    currentUser: AuthUser,
    requestedBranchId: string,
  ): string {
    if (currentUser.role === UserRole.ADMIN) {
      return requestedBranchId;
    }

    if (!currentUser.branchId) {
      throw new ForbiddenException('Non-admin account is missing branch assignment');
    }

    if (requestedBranchId !== currentUser.branchId) {
      throw new ForbiddenException('Access to this branch is forbidden');
    }

    return currentUser.branchId;
  }

  private assertBranchAccess(currentUser: AuthUser, orderBranchId: string): void {
    if (currentUser.role === UserRole.ADMIN) {
      return;
    }

    if (!currentUser.branchId) {
      throw new ForbiddenException('Non-admin account is missing branch assignment');
    }

    if (orderBranchId !== currentUser.branchId) {
      throw new ForbiddenException('Access to this branch is forbidden');
    }
  }

  private mapOrderSummary(order: DeliveryOrderListRecord): DeliveryOrderSummary {
    return {
      id: order.id,
      orderCode: order.orderCode,
      branchId: order.branchId,
      status: order.status,
      recipientName: order.recipientName,
      recipientPhone: order.recipientPhone,
      deliveryAddress: order.deliveryAddress,
      note: order.note,
      assignedTo: order.assignedTo,
      createdBy: order.createdBy,
      failedReason: order.failedReason,
      version: order.version,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      branch: order.branch,
      assignee: order.assignee,
      creator: order.creator,
      itemCount: order.items.length,
      totalQuantity: order.items.reduce((sum, item) => sum + item.quantity, 0),
    };
  }

  private mapOrderDetail(order: DeliveryOrderDetailRecord): DeliveryOrderDetail {
    return {
      id: order.id,
      orderCode: order.orderCode,
      branchId: order.branchId,
      status: order.status,
      recipientName: order.recipientName,
      recipientPhone: order.recipientPhone,
      deliveryAddress: order.deliveryAddress,
      note: order.note,
      assignedTo: order.assignedTo,
      createdBy: order.createdBy,
      failedReason: order.failedReason,
      version: order.version,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      branch: order.branch,
      assignee: order.assignee,
      creator: order.creator,
      itemCount: order.items.length,
      totalQuantity: order.items.reduce((sum, item) => sum + item.quantity, 0),
      items: order.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        batchId: item.batchId,
        quantity: item.quantity,
        product: item.product,
        batch: {
          id: item.batch.id,
          batchNumber: item.batch.batchNumber,
          expiredAt: this.formatDateOnly(item.batch.expiredAt),
          quantityOnHand: item.batch.quantityOnHand,
          quantityReserved: item.batch.quantityReserved,
        },
      })),
      statusHistories: order.statusHistories.map((history) => this.mapHistoryItem(history)),
    };
  }

  private mapHistoryItem(history: DeliveryStatusHistoryRecord): DeliveryStatusHistoryItem {
    return {
      id: history.id,
      deliveryOrderId: history.deliveryOrderId,
      fromStatus: history.fromStatus,
      toStatus: history.toStatus,
      changedBy: history.changedBy,
      note: history.note,
      createdAt: history.createdAt.toISOString(),
      changer: history.changer,
    };
  }

  private generateOrderCode(): string {
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const day = String(now.getUTCDate()).padStart(2, '0');
    const suffix = randomBytes(2).toString('hex').toUpperCase();
    return `${ORDER_CODE_PREFIX}-${year}${month}${day}-${suffix}`;
  }

  private getUtcToday(): Date {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  }

  private formatDateOnly(value: Date | string): string {
    if (typeof value === 'string') {
      return value.slice(0, 10);
    }
    return value.toISOString().slice(0, 10);
  }

  private isOrderCodeUniqueError(error: unknown): boolean {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
      return false;
    }
    const target = error.meta?.target;
    if (Array.isArray(target)) {
      return target.some((item) => item === 'order_code' || item === 'orderCode');
    }
    if (typeof target === 'string') {
      return target.includes('order_code') || target.includes('orderCode');
    }
    return false;
  }
}
