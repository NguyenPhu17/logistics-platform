import {
  BadRequestException,
  ConflictException,
  ExecutionContext,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { DeliveryStatus, Prisma, StockMovementType, UserRole } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuthUser, BranchScopeGuard, RolesGuard } from '../auth';
import { InventoryService } from '../inventory/inventory.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime';
import { DeliveryOrdersController } from './delivery-orders.controller';
import { DeliveryOrdersService } from './delivery-orders.service';
import { AssignDeliveryOrderDto } from './dto/assign-delivery-order.dto';
import { CreateDeliveryOrderDto } from './dto/create-delivery-order.dto';
import { QueryDeliveryAssigneesDto } from './dto/query-delivery-assignees.dto';
import { UpdateDeliveryOrderStatusDto } from './dto/update-delivery-order-status.dto';

const BRANCH_HN_ID = '11111111-1111-1111-1111-111111111111';
const BRANCH_HCM_ID = '22222222-2222-2222-2222-222222222222';
const PRODUCT_1_ID = '33333333-3333-3333-3333-333333333333';
const PRODUCT_2_ID = '44444444-4444-4444-4444-444444444444';
const BATCH_A_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const BATCH_B_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const BATCH_C_ID = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const ORDER_1_ID = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const DISPATCHER_HN_ID = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
const DISPATCHER_HCM_ID = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

const ADMIN_USER: AuthUser = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'admin@logistics.local',
  fullName: 'System Admin',
  role: UserRole.ADMIN,
  branchId: null,
  branch: null,
};

const MANAGER_HN: AuthUser = {
  id: '00000000-0000-0000-0000-000000000002',
  email: 'manager.hn@logistics.local',
  fullName: 'Manager HN',
  role: UserRole.WAREHOUSE_MANAGER,
  branchId: BRANCH_HN_ID,
  branch: { id: BRANCH_HN_ID, code: 'WH-HN-01', name: 'Kho Tổng Hà Nội' },
};

const DISPATCHER_HN: AuthUser = {
  id: DISPATCHER_HN_ID,
  email: 'dispatcher.hn@logistics.local',
  fullName: 'Dispatcher HN',
  role: UserRole.DISPATCHER,
  branchId: BRANCH_HN_ID,
  branch: { id: BRANCH_HN_ID, code: 'WH-HN-01', name: 'Kho Tổng Hà Nội' },
};

const MANAGER_NO_BRANCH: AuthUser = {
  id: '00000000-0000-0000-0000-000000000003',
  email: 'manager.none@logistics.local',
  fullName: 'Manager No Branch',
  role: UserRole.WAREHOUSE_MANAGER,
  branchId: null,
  branch: null,
};

function makeDate(daysFromToday: number): Date {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  return d;
}

function sqlContains(query: unknown, fragment: string): boolean {
  const sql = query as { strings?: readonly string[]; sql?: string };
  if (typeof sql?.sql === 'string') {
    return sql.sql.includes(fragment);
  }
  if (Array.isArray(sql?.strings)) {
    return sql.strings.join(' ').includes(fragment);
  }
  return false;
}

interface MockBatch {
  id: string;
  branchId: string;
  productId: string;
  batchNumber: string;
  manufacturedAt: Date | null;
  expiredAt: Date;
  quantityOnHand: number;
  quantityReserved: number;
  version: number;
}

interface MockOrder {
  id: string;
  orderCode: string;
  branchId: string;
  status: DeliveryStatus;
  recipientName: string;
  recipientPhone: string;
  deliveryAddress: string;
  note: string | null;
  assignedTo: string | null;
  createdBy: string;
  failedReason: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

interface MockOrderItem {
  id: string;
  deliveryOrderId: string;
  productId: string;
  batchId: string;
  quantity: number;
}

interface MockHistory {
  id: string;
  deliveryOrderId: string;
  fromStatus: DeliveryStatus | null;
  toStatus: DeliveryStatus;
  changedBy: string;
  note: string | null;
  createdAt: Date;
}

interface MockMovement {
  id: string;
  branchId: string;
  productId: string;
  batchId: string;
  type: StockMovementType;
  quantityDelta: number;
  balanceBefore: number;
  balanceAfter: number;
  referenceType: string | null;
  referenceId: string | null;
  note: string | null;
  createdBy: string;
}

function toLockedBatchRow(b: MockBatch) {
  return {
    id: b.id,
    branch_id: b.branchId,
    product_id: b.productId,
    batch_number: b.batchNumber,
    manufactured_at: b.manufacturedAt,
    expired_at: b.expiredAt,
    quantity_on_hand: b.quantityOnHand,
    quantity_reserved: b.quantityReserved,
    version: b.version,
  };
}

function toLockedOrderRow(o: MockOrder) {
  return {
    id: o.id,
    order_code: o.orderCode,
    branch_id: o.branchId,
    status: o.status,
    failed_reason: o.failedReason,
    version: o.version,
  };
}

function createMockContext(
  controller: object,
  handler: object,
  user: AuthUser,
  req: {
    params?: Record<string, unknown>;
    query?: Record<string, unknown>;
    body?: Record<string, unknown>;
  } = {},
): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({
      getRequest: () => ({
        user,
        params: req.params ?? {},
        query: req.query ?? {},
        body: req.body ?? {},
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('DeliveryOrdersService', () => {
  let service: DeliveryOrdersService;
  let inventoryService: { invalidateBranchSummaryCache: jest.Mock };
  let realtimeService: {
    emitDeliveryCreated: jest.Mock;
    emitDeliveryStatusUpdated: jest.Mock;
    emitInventoryUpdated: jest.Mock;
    emitReportStatusUpdated: jest.Mock;
  };
  let batches: Map<string, MockBatch>;
  let orders: Map<string, MockOrder>;
  let orderItems: MockOrderItem[];
  let histories: MockHistory[];
  let movements: MockMovement[];
  let users: Map<string, { id: string; fullName: string; email: string; role: UserRole; branchId: string | null; isActive: boolean }>;
  let branches: Map<string, { id: string; code: string; name: string; isActive: boolean }>;
  let products: Map<string, { id: string; sku: string; name: string; unit: string; isActive: boolean }>;
  let tx: {
    branch: { findUnique: jest.Mock };
    product: { findMany: jest.Mock };
    user: { findUnique: jest.Mock };
    productBatch: { update: jest.Mock };
    stockMovement: { create: jest.Mock };
    deliveryOrder: { create: jest.Mock; updateMany: jest.Mock; findUnique: jest.Mock };
    deliveryOrderItem: { findMany: jest.Mock };
    deliveryStatusHistory: { create: jest.Mock };
    $queryRaw: jest.Mock;
  };
  let prisma: {
    deliveryOrder: { findMany: jest.Mock; count: jest.Mock; findUnique: jest.Mock };
    deliveryStatusHistory: { findMany: jest.Mock };
    user: { findMany: jest.Mock };
    $transaction: jest.Mock;
  };

  function buildOrderDetailRecord(order: MockOrder) {
    const branch = branches.get(order.branchId)!;
    const creator = users.get(order.createdBy)!;
    const assignee = order.assignedTo ? (users.get(order.assignedTo) ?? null) : null;
    const items = orderItems
      .filter((item) => item.deliveryOrderId === order.id)
      .sort((a, b) => a.batchId.localeCompare(b.batchId))
      .map((item) => {
        const product = products.get(item.productId)!;
        const batch = batches.get(item.batchId)!;
        return {
          ...item,
          product: { id: product.id, sku: product.sku, name: product.name, unit: product.unit },
          batch: {
            id: batch.id,
            batchNumber: batch.batchNumber,
            expiredAt: batch.expiredAt,
            quantityOnHand: batch.quantityOnHand,
            quantityReserved: batch.quantityReserved,
          },
        };
      });
    const statusHistories = histories
      .filter((h) => h.deliveryOrderId === order.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((h) => {
        const changer = users.get(h.changedBy)!;
        return {
          ...h,
          changer: { id: changer.id, fullName: changer.fullName, email: changer.email, role: changer.role },
        };
      });

    return {
      ...order,
      branch: { id: branch.id, code: branch.code, name: branch.name },
      creator: { id: creator.id, fullName: creator.fullName, email: creator.email, role: creator.role },
      assignee: assignee
        ? { id: assignee.id, fullName: assignee.fullName, email: assignee.email, role: assignee.role }
        : null,
      items,
      statusHistories,
    };
  }

  function seedDefaultOrder(status: DeliveryStatus = DeliveryStatus.PENDING, qty = 10) {
    const now = new Date('2026-12-19T00:00:00.000Z');
    const order: MockOrder = {
      id: ORDER_1_ID,
      orderCode: 'DO-20261219-0001',
      branchId: BRANCH_HN_ID,
      status,
      recipientName: 'Nguyen Van A',
      recipientPhone: '0901234567',
      deliveryAddress: '123 Cau Giay, Ha Noi',
      note: null,
      assignedTo: null,
      createdBy: MANAGER_HN.id,
      failedReason: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    orders.set(order.id, order);
    orderItems.push({
      id: 'item-1',
      deliveryOrderId: order.id,
      productId: PRODUCT_1_ID,
      batchId: BATCH_A_ID,
      quantity: qty,
    });
    histories.push({
      id: 'hist-1',
      deliveryOrderId: order.id,
      fromStatus: null,
      toStatus: DeliveryStatus.PENDING,
      changedBy: MANAGER_HN.id,
      note: 'Initial order',
      createdAt: now,
    });
    return order;
  }

  beforeEach(async () => {
    batches = new Map<string, MockBatch>([
      [
        BATCH_A_ID,
        {
          id: BATCH_A_ID,
          branchId: BRANCH_HN_ID,
          productId: PRODUCT_1_ID,
          batchNumber: 'LOT-A',
          manufacturedAt: makeDate(-30),
          expiredAt: makeDate(10),
          quantityOnHand: 50,
          quantityReserved: 10,
          version: 1,
        },
      ],
      [
        BATCH_B_ID,
        {
          id: BATCH_B_ID,
          branchId: BRANCH_HN_ID,
          productId: PRODUCT_1_ID,
          batchNumber: 'LOT-B',
          manufacturedAt: makeDate(-20),
          expiredAt: makeDate(30),
          quantityOnHand: 40,
          quantityReserved: 0,
          version: 1,
        },
      ],
      [
        BATCH_C_ID,
        {
          id: BATCH_C_ID,
          branchId: BRANCH_HN_ID,
          productId: PRODUCT_1_ID,
          batchNumber: 'LOT-EXPIRED',
          manufacturedAt: makeDate(-90),
          expiredAt: makeDate(-5),
          quantityOnHand: 100,
          quantityReserved: 0,
          version: 1,
        },
      ],
    ]);

    branches = new Map([
      [BRANCH_HN_ID, { id: BRANCH_HN_ID, code: 'WH-HN-01', name: 'Kho Hà Nội', isActive: true }],
      [BRANCH_HCM_ID, { id: BRANCH_HCM_ID, code: 'WH-HCM-01', name: 'Kho HCM', isActive: true }],
    ]);

    products = new Map([
      [PRODUCT_1_ID, { id: PRODUCT_1_ID, sku: 'SKU-001', name: 'Sữa tươi', unit: 'thùng', isActive: true }],
      [PRODUCT_2_ID, { id: PRODUCT_2_ID, sku: 'SKU-002', name: 'Nước suối', unit: 'thùng', isActive: true }],
    ]);

    users = new Map([
      [ADMIN_USER.id, { id: ADMIN_USER.id, fullName: ADMIN_USER.fullName, email: ADMIN_USER.email, role: ADMIN_USER.role, branchId: null, isActive: true }],
      [MANAGER_HN.id, { id: MANAGER_HN.id, fullName: MANAGER_HN.fullName, email: MANAGER_HN.email, role: MANAGER_HN.role, branchId: BRANCH_HN_ID, isActive: true }],
      [DISPATCHER_HN_ID, { id: DISPATCHER_HN_ID, fullName: DISPATCHER_HN.fullName, email: DISPATCHER_HN.email, role: DISPATCHER_HN.role, branchId: BRANCH_HN_ID, isActive: true }],
      [DISPATCHER_HCM_ID, { id: DISPATCHER_HCM_ID, fullName: 'Dispatcher HCM', email: 'disp.hcm@logistics.local', role: UserRole.DISPATCHER, branchId: BRANCH_HCM_ID, isActive: true }],
    ]);

    orders = new Map();
    orderItems = [];
    histories = [];
    movements = [];

    let seq = 1;
    tx = {
      branch: {
        findUnique: jest.fn(({ where }) => Promise.resolve(branches.get(where.id) ?? null)),
      },
      product: {
        findMany: jest.fn(({ where }) => {
          const ids: string[] = where.id?.in ?? [];
          return Promise.resolve(ids.map((id) => products.get(id)).filter(Boolean));
        }),
      },
      user: {
        findUnique: jest.fn(({ where }) => Promise.resolve(users.get(where.id) ?? null)),
      },
      productBatch: {
        update: jest.fn(({ where, data }) => {
          const batch = batches.get(where.id)!;
          if (typeof data.quantityOnHand === 'number') {
            batch.quantityOnHand = data.quantityOnHand;
          }
          if (typeof data.quantityReserved === 'number') {
            batch.quantityReserved = data.quantityReserved;
          }
          if (data.version?.increment) {
            batch.version += data.version.increment;
          }
          return Promise.resolve({ ...batch });
        }),
      },
      stockMovement: {
        create: jest.fn(({ data }) => {
          const movement: MockMovement = { id: `mov-${seq++}`, ...data };
          movements.push(movement);
          return Promise.resolve(movement);
        }),
      },
      deliveryOrder: {
        create: jest.fn(({ data }) => {
          const now = new Date('2026-12-19T10:00:00.000Z');
          const id = data.id ?? `order-${seq++}`;
          const order: MockOrder = {
            id,
            orderCode: data.orderCode,
            branchId: data.branchId,
            status: data.status,
            recipientName: data.recipientName,
            recipientPhone: data.recipientPhone,
            deliveryAddress: data.deliveryAddress,
            note: data.note ?? null,
            assignedTo: null,
            createdBy: data.createdBy,
            failedReason: null,
            version: data.version ?? 1,
            createdAt: now,
            updatedAt: now,
          };
          orders.set(id, order);
          for (const item of data.items?.create ?? []) {
            orderItems.push({ id: `item-${seq++}`, deliveryOrderId: id, ...item });
          }
          if (data.statusHistories?.create) {
            histories.push({
              id: `hist-${seq++}`,
              deliveryOrderId: id,
              fromStatus: data.statusHistories.create.fromStatus,
              toStatus: data.statusHistories.create.toStatus,
              changedBy: data.statusHistories.create.changedBy,
              note: data.statusHistories.create.note ?? null,
              createdAt: now,
            });
          }
          return Promise.resolve(buildOrderDetailRecord(order));
        }),
        updateMany: jest.fn(({ where, data }) => {
          const order = orders.get(where.id);
          if (!order || (where.version !== undefined && order.version !== where.version)) {
            return Promise.resolve({ count: 0 });
          }
          if (data.status !== undefined) {
            order.status = data.status;
          }
          if (data.assignedTo !== undefined) {
            order.assignedTo = data.assignedTo;
          }
          if (data.failedReason !== undefined) {
            order.failedReason = data.failedReason;
          }
          if (data.version?.increment) {
            order.version += data.version.increment;
          }
          order.updatedAt = new Date('2026-12-19T12:00:00.000Z');
          return Promise.resolve({ count: 1 });
        }),
        findUnique: jest.fn(({ where }) => {
          const order = orders.get(where.id);
          return Promise.resolve(order ? buildOrderDetailRecord(order) : null);
        }),
      },
      deliveryOrderItem: {
        findMany: jest.fn(({ where }) =>
          Promise.resolve(
            orderItems
              .filter((item) => item.deliveryOrderId === where.deliveryOrderId)
              .sort((a, b) => a.batchId.localeCompare(b.batchId)),
          ),
        ),
      },
      deliveryStatusHistory: {
        create: jest.fn(({ data }) => {
          const record: MockHistory = {
            id: `hist-${seq++}`,
            deliveryOrderId: data.deliveryOrderId,
            fromStatus: data.fromStatus,
            toStatus: data.toStatus,
            changedBy: data.changedBy,
            note: data.note ?? null,
            createdAt: new Date(Date.UTC(2026, 11, 19, 10, seq)),
          };
          histories.push(record);
          return Promise.resolve(record);
        }),
      },
      $queryRaw: jest.fn((query: { values?: unknown[] }) => {
        if (sqlContains(query, 'FROM "delivery_orders"')) {
          const orderId = String(query.values?.[0]);
          const order = orders.get(orderId);
          return Promise.resolve(order ? [toLockedOrderRow(order)] : []);
        }
        if (sqlContains(query, 'FROM "product_batches"') && sqlContains(query, 'FOR UPDATE')) {
          const ids = (query.values?.[0] as string[]) ?? [];
          const rows = ids
            .map((id) => batches.get(id))
            .filter((b): b is MockBatch => Boolean(b))
            .sort((a, b) => a.id.localeCompare(b.id))
            .map(toLockedBatchRow);
          return Promise.resolve(rows);
        }
        if (sqlContains(query, 'SELECT "id"') && sqlContains(query, 'FROM "product_batches"')) {
          const branchId = String(query.values?.[0]);
          const productIds = (query.values?.[1] as string[]) ?? [];
          const todayStr = makeDate(0).toISOString().slice(0, 10);
          const rows = Array.from(batches.values())
            .filter(
              (b) =>
                b.branchId === branchId &&
                productIds.includes(b.productId) &&
                b.expiredAt.toISOString().slice(0, 10) >= todayStr &&
                b.quantityOnHand > b.quantityReserved,
            )
            .sort((a, b) => {
              const diff = a.expiredAt.getTime() - b.expiredAt.getTime();
              return diff !== 0 ? diff : a.id.localeCompare(b.id);
            })
            .map((b) => ({ id: b.id }));
          return Promise.resolve(rows);
        }
        return Promise.resolve([]);
      }),
    };

    let txChain: Promise<unknown> = Promise.resolve();
    prisma = {
      deliveryOrder: {
        findMany: jest.fn(() => Promise.resolve([])),
        count: jest.fn(() => Promise.resolve(0)),
        findUnique: jest.fn(({ where }) => {
          const order = orders.get(where.id);
          return Promise.resolve(order ? buildOrderDetailRecord(order) : null);
        }),
      },
      deliveryStatusHistory: {
        findMany: jest.fn(({ where }) => {
          const list = histories
            .filter((h) => h.deliveryOrderId === where.deliveryOrderId)
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
            .map((h) => {
              const changer = users.get(h.changedBy)!;
              return {
                ...h,
                changer: { id: changer.id, fullName: changer.fullName, email: changer.email, role: changer.role },
              };
            });
          return Promise.resolve(list);
        }),
      },
      user: {
        findMany: jest.fn(({ where }) => {
          const list = Array.from(users.values())
            .filter((u) => {
              if (where?.isActive !== undefined && u.isActive !== where.isActive) {
                return false;
              }
              if (where?.branchId !== undefined && u.branchId !== where.branchId) {
                return false;
              }
              return true;
            })
            .sort((a, b) => a.fullName.localeCompare(b.fullName))
            .map((u) => ({
              id: u.id,
              fullName: u.fullName,
              email: u.email,
              role: u.role,
            }));
          return Promise.resolve(list);
        }),
      },
      $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => {
        const next = txChain.then(() => callback(tx));
        txChain = next.catch(() => undefined);
        return next;
      }),
    };

    inventoryService = {
      invalidateBranchSummaryCache: jest.fn().mockResolvedValue(undefined),
    };

    realtimeService = {
      emitDeliveryCreated: jest.fn().mockReturnValue(true),
      emitDeliveryStatusUpdated: jest.fn().mockReturnValue(true),
      emitInventoryUpdated: jest.fn().mockReturnValue(true),
      emitReportStatusUpdated: jest.fn().mockReturnValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DeliveryOrdersService,
        { provide: PrismaService, useValue: prisma },
        { provide: InventoryService, useValue: inventoryService },
        { provide: RealtimeService, useValue: realtimeService },
      ],
    }).compile();

    service = module.get(DeliveryOrdersService);
  });

  describe('findAll', () => {
    it('scopes non-ADMIN queries to their own branch and supports filters/search', async () => {
      const order = seedDefaultOrder();
      prisma.deliveryOrder.findMany.mockResolvedValue([buildOrderDetailRecord(order)]);
      prisma.deliveryOrder.count.mockResolvedValue(1);

      const res = await service.findAll(
        {
          page: 2,
          limit: 10,
          status: DeliveryStatus.PENDING,
          assignedTo: DISPATCHER_HN_ID,
          search: 'DO-2026',
        },
        DISPATCHER_HN,
      );

      expect(prisma.deliveryOrder.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            branchId: BRANCH_HN_ID,
            status: DeliveryStatus.PENDING,
            assignedTo: DISPATCHER_HN_ID,
            OR: [
              { orderCode: { contains: 'DO-2026', mode: 'insensitive' } },
              { recipientName: { contains: 'DO-2026', mode: 'insensitive' } },
              { recipientPhone: { contains: 'DO-2026', mode: 'insensitive' } },
            ],
          },
          skip: 10,
          take: 10,
        }),
      );
      expect(res.total).toBe(1);
      expect(res.data[0].itemCount).toBe(1);
      expect(res.data[0].totalQuantity).toBe(10);
    });

    it('rejects non-ADMIN querying another branch with 403 Forbidden', async () => {
      await expect(
        service.findAll({ branchId: BRANCH_HCM_ID }, MANAGER_HN),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects non-ADMIN without branch assignment with 403 Forbidden', async () => {
      await expect(service.findAll({}, MANAGER_NO_BRANCH)).rejects.toThrow(ForbiddenException);
    });

    it('allows ADMIN to query across all branches', async () => {
      await service.findAll({}, ADMIN_USER);
      expect(prisma.deliveryOrder.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: {} }),
      );
    });
  });

  describe('listAssignees', () => {
    it('returns active users for ADMIN across all branches or filtered by query.branchId', async () => {
      const allActive = await service.listAssignees({}, ADMIN_USER);
      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: { isActive: true },
        select: { id: true, fullName: true, email: true, role: true },
        orderBy: { fullName: 'asc' },
      });
      expect(allActive.map((u) => u.id)).toEqual(
        expect.arrayContaining([ADMIN_USER.id, MANAGER_HN.id, DISPATCHER_HN_ID, DISPATCHER_HCM_ID]),
      );

      prisma.user.findMany.mockClear();
      const hnOnly = await service.listAssignees({ branchId: BRANCH_HN_ID }, ADMIN_USER);
      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: { isActive: true, branchId: BRANCH_HN_ID },
        select: { id: true, fullName: true, email: true, role: true },
        orderBy: { fullName: 'asc' },
      });
      expect(hnOnly.map((u) => u.id)).toEqual([DISPATCHER_HN_ID, MANAGER_HN.id]);
      for (const user of hnOnly) {
        expect(Object.keys(user).sort()).toEqual(['email', 'fullName', 'id', 'role']);
      }
    });

    it('returns only active users in WAREHOUSE_MANAGER own branch (including when matching branchId is passed)', async () => {
      users.set('00000000-0000-0000-0000-000000000099', {
        id: '00000000-0000-0000-0000-000000000099',
        fullName: 'Inactive HN User',
        email: 'inactive.hn@logistics.local',
        role: UserRole.DISPATCHER,
        branchId: BRANCH_HN_ID,
        isActive: false,
      });

      const resultWithoutQuery = await service.listAssignees({}, MANAGER_HN);
      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: { isActive: true, branchId: BRANCH_HN_ID },
        select: { id: true, fullName: true, email: true, role: true },
        orderBy: { fullName: 'asc' },
      });
      expect(resultWithoutQuery.map((u) => u.id)).toEqual([DISPATCHER_HN_ID, MANAGER_HN.id]);

      const resultWithMatchingQuery = await service.listAssignees(
        { branchId: BRANCH_HN_ID },
        MANAGER_HN,
      );
      expect(resultWithMatchingQuery.map((u) => u.id)).toEqual([DISPATCHER_HN_ID, MANAGER_HN.id]);
    });

    it('rejects WAREHOUSE_MANAGER querying another branch with 403 Forbidden', async () => {
      await expect(
        service.listAssignees({ branchId: BRANCH_HCM_ID }, MANAGER_HN),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.user.findMany).not.toHaveBeenCalled();
    });

    it('rejects WAREHOUSE_MANAGER without branch assignment with 403 Forbidden', async () => {
      await expect(service.listAssignees({}, MANAGER_NO_BRANCH)).rejects.toThrow(
        ForbiddenException,
      );
      expect(prisma.user.findMany).not.toHaveBeenCalled();
    });
  });

  describe('findById & getHistory', () => {
    it('returns order detail with items and histories for authorized user', async () => {
      seedDefaultOrder();
      const result = await service.findById(ORDER_1_ID, MANAGER_HN);
      expect(result.orderCode).toBe('DO-20261219-0001');
      expect(result.items).toHaveLength(1);
      expect(result.items[0].batch.batchNumber).toBe('LOT-A');
      expect(result.statusHistories).toHaveLength(1);
    });

    it('throws 403 when non-ADMIN accesses another branch order', async () => {
      const order = seedDefaultOrder();
      order.branchId = BRANCH_HCM_ID;
      await expect(service.findById(ORDER_1_ID, MANAGER_HN)).rejects.toThrow(ForbiddenException);
      await expect(service.getHistory(ORDER_1_ID, DISPATCHER_HN)).rejects.toThrow(ForbiddenException);
    });

    it('throws 404 when order does not exist', async () => {
      await expect(service.findById(ORDER_1_ID, ADMIN_USER)).rejects.toThrow(NotFoundException);
      await expect(service.getHistory(ORDER_1_ID, ADMIN_USER)).rejects.toThrow(NotFoundException);
    });

    it('returns history sorted by createdAt ASC', async () => {
      seedDefaultOrder();
      histories.push({
        id: 'hist-2',
        deliveryOrderId: ORDER_1_ID,
        fromStatus: DeliveryStatus.PENDING,
        toStatus: DeliveryStatus.PICKING,
        changedBy: DISPATCHER_HN_ID,
        note: 'Started picking',
        createdAt: new Date('2026-12-19T01:00:00.000Z'),
      });

      const history = await service.getHistory(ORDER_1_ID, DISPATCHER_HN);
      expect(history.map((h) => h.toStatus)).toEqual([
        DeliveryStatus.PENDING,
        DeliveryStatus.PICKING,
      ]);
    });
  });

  describe('create', () => {
    it('creates order with explicit batch, reserves stock, writes initial history, invalidates cache', async () => {
      const result = await service.create(
        {
          branchId: BRANCH_HN_ID,
          recipientName: 'Tran Thi B',
          recipientPhone: '0987654321',
          deliveryAddress: '456 Lang Ha, Ha Noi',
          note: 'Giao gio hanh chinh',
          items: [{ productId: PRODUCT_1_ID, batchId: BATCH_A_ID, quantity: 15 }],
        },
        DISPATCHER_HN,
      );

      expect(result.orderCode).toMatch(/^DO-\d{8}-[0-9A-F]{4}$/);
      expect(result.status).toBe(DeliveryStatus.PENDING);
      expect(result.items).toHaveLength(1);
      expect(result.items[0].batchId).toBe(BATCH_A_ID);
      expect(result.items[0].quantity).toBe(15);
      expect(batches.get(BATCH_A_ID)!.quantityOnHand).toBe(50);
      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(25);
      expect(batches.get(BATCH_A_ID)!.version).toBe(2);
      expect(result.statusHistories).toHaveLength(1);
      expect(result.statusHistories[0].fromStatus).toBeNull();
      expect(result.statusHistories[0].toStatus).toBe(DeliveryStatus.PENDING);
      expect(movements).toHaveLength(0);
      expect(inventoryService.invalidateBranchSummaryCache).toHaveBeenCalledWith(BRANCH_HN_ID);
      expect(realtimeService.emitDeliveryCreated).toHaveBeenCalledTimes(1);
      expect(realtimeService.emitDeliveryCreated).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: result.id,
          orderCode: result.orderCode,
          branchId: BRANCH_HN_ID,
          status: DeliveryStatus.PENDING,
          createdBy: DISPATCHER_HN.id,
          createdAt: result.createdAt,
        }),
      );
      expect(realtimeService.emitInventoryUpdated).toHaveBeenCalledTimes(1);
      expect(realtimeService.emitInventoryUpdated).toHaveBeenCalledWith(
        expect.objectContaining({
          branchId: BRANCH_HN_ID,
          action: 'ORDER_RESERVE',
          productIds: [PRODUCT_1_ID],
          batchIds: [BATCH_A_ID],
          updatedBy: DISPATCHER_HN.id,
          referenceId: result.id,
        }),
      );
      expect(prisma.$transaction.mock.invocationCallOrder[0]).toBeLessThan(
        realtimeService.emitDeliveryCreated.mock.invocationCallOrder[0],
      );
      expect(prisma.$transaction.mock.invocationCallOrder[0]).toBeLessThan(
        realtimeService.emitInventoryUpdated.mock.invocationCallOrder[0],
      );

      const lockCall = tx.$queryRaw.mock.calls.find(
        (call) => sqlContains(call[0], 'FOR UPDATE') && sqlContains(call[0], 'ORDER BY "id" ASC'),
      );
      expect(lockCall).toBeDefined();
    });

    it('merges duplicate explicit batch items to avoid UNIQUE(delivery_order_id, batch_id) violation', async () => {
      const result = await service.create(
        {
          branchId: BRANCH_HN_ID,
          recipientName: 'Tran Thi B',
          recipientPhone: '0987654321',
          deliveryAddress: '456 Lang Ha',
          items: [
            { productId: PRODUCT_1_ID, batchId: BATCH_A_ID, quantity: 10 },
            { productId: PRODUCT_1_ID, batchId: BATCH_A_ID, quantity: 15 },
          ],
        },
        MANAGER_HN,
      );

      expect(result.items).toHaveLength(1);
      expect(result.items[0].quantity).toBe(25);
      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(35);
    });

    it('auto-allocates FEFO across non-expired batches and skips expired batches', async () => {
      const result = await service.create(
        {
          branchId: BRANCH_HN_ID,
          recipientName: 'Le Van C',
          recipientPhone: '0911222333',
          deliveryAddress: '789 Kim Ma',
          items: [{ productId: PRODUCT_1_ID, quantity: 55 }],
        },
        MANAGER_HN,
      );

      expect(result.items).toHaveLength(2);
      const allocA = result.items.find((i) => i.batchId === BATCH_A_ID)!;
      const allocB = result.items.find((i) => i.batchId === BATCH_B_ID)!;
      expect(allocA.quantity).toBe(40);
      expect(allocB.quantity).toBe(15);
      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(50);
      expect(batches.get(BATCH_B_ID)!.quantityReserved).toBe(15);
      expect(batches.get(BATCH_C_ID)!.quantityReserved).toBe(0);
      expect(inventoryService.invalidateBranchSummaryCache).toHaveBeenCalledWith(BRANCH_HN_ID);
    });

    it('handles mixed explicit and FEFO items for the same product without double-allocation', async () => {
      const result = await service.create(
        {
          branchId: BRANCH_HN_ID,
          recipientName: 'Le Van C',
          recipientPhone: '0911222333',
          deliveryAddress: '789 Kim Ma',
          items: [
            { productId: PRODUCT_1_ID, batchId: BATCH_A_ID, quantity: 25 },
            { productId: PRODUCT_1_ID, quantity: 25 },
          ],
        },
        MANAGER_HN,
      );

      const allocA = result.items.find((i) => i.batchId === BATCH_A_ID)!;
      const allocB = result.items.find((i) => i.batchId === BATCH_B_ID)!;
      expect(allocA.quantity).toBe(40);
      expect(allocB.quantity).toBe(10);
      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(50);
      expect(batches.get(BATCH_B_ID)!.quantityReserved).toBe(10);
    });

    it('rejects insufficient available stock with 409 Conflict and skips cache invalidation', async () => {
      await expect(
        service.create(
          {
            branchId: BRANCH_HN_ID,
            recipientName: 'Test',
            recipientPhone: '0900000000',
            deliveryAddress: 'HN',
            items: [{ productId: PRODUCT_1_ID, quantity: 81 }],
          },
          MANAGER_HN,
        ),
      ).rejects.toThrow(ConflictException);

      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(10);
      expect(batches.get(BATCH_B_ID)!.quantityReserved).toBe(0);
      expect(inventoryService.invalidateBranchSummaryCache).not.toHaveBeenCalled();
      expect(realtimeService.emitDeliveryCreated).not.toHaveBeenCalled();
      expect(realtimeService.emitInventoryUpdated).not.toHaveBeenCalled();
    });

    it('rejects expired explicit batch with 409 Conflict', async () => {
      await expect(
        service.create(
          {
            branchId: BRANCH_HN_ID,
            recipientName: 'Test',
            recipientPhone: '0900000000',
            deliveryAddress: 'HN',
            items: [{ productId: PRODUCT_1_ID, batchId: BATCH_C_ID, quantity: 5 }],
          },
          MANAGER_HN,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects explicit batch belonging to a different branch with 403 Forbidden', async () => {
      batches.get(BATCH_A_ID)!.branchId = BRANCH_HCM_ID;
      await expect(
        service.create(
          {
            branchId: BRANCH_HN_ID,
            recipientName: 'Test',
            recipientPhone: '0900000000',
            deliveryAddress: 'HN',
            items: [{ productId: PRODUCT_1_ID, batchId: BATCH_A_ID, quantity: 5 }],
          },
          ADMIN_USER,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects explicit batch with mismatched product with 400 BadRequest', async () => {
      await expect(
        service.create(
          {
            branchId: BRANCH_HN_ID,
            recipientName: 'Test',
            recipientPhone: '0900000000',
            deliveryAddress: 'HN',
            items: [{ productId: PRODUCT_2_ID, batchId: BATCH_A_ID, quantity: 5 }],
          },
          MANAGER_HN,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects creating order for another branch by non-ADMIN with 403 Forbidden', async () => {
      await expect(
        service.create(
          {
            branchId: BRANCH_HCM_ID,
            recipientName: 'Test',
            recipientPhone: '0900000000',
            deliveryAddress: 'HCM',
            items: [{ productId: PRODUCT_1_ID, quantity: 1 }],
          },
          MANAGER_HN,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('retries orderCode generation on P2002 collision', async () => {
      const originalCreate = tx.deliveryOrder.create.getMockImplementation()!;
      const collisionError = new Prisma.PrismaClientKnownRequestError('Unique failed', {
        code: 'P2002',
        clientVersion: '6.6.0',
        meta: { target: ['order_code'] },
      });

      tx.deliveryOrder.create
        .mockRejectedValueOnce(collisionError)
        .mockImplementationOnce(originalCreate);

      const result = await service.create(
        {
          branchId: BRANCH_HN_ID,
          recipientName: 'Retry User',
          recipientPhone: '0900000001',
          deliveryAddress: 'HN',
          items: [{ productId: PRODUCT_1_ID, batchId: BATCH_B_ID, quantity: 5 }],
        },
        MANAGER_HN,
      );

      expect(tx.deliveryOrder.create).toHaveBeenCalledTimes(2);
      expect(result.orderCode).toMatch(/^DO-\d{8}-[0-9A-F]{4}$/);
    });
  });

  describe('assign', () => {
    it('assigns an active user from the same branch and increments version', async () => {
      seedDefaultOrder(DeliveryStatus.PENDING);
      const updated = await service.assign(
        ORDER_1_ID,
        { assignedTo: DISPATCHER_HN_ID },
        MANAGER_HN,
      );
      expect(updated.assignedTo).toBe(DISPATCHER_HN_ID);
      expect(updated.version).toBe(2);
      expect(inventoryService.invalidateBranchSummaryCache).not.toHaveBeenCalled();
    });

    it('allows assigning an ADMIN user with null branchId', async () => {
      seedDefaultOrder(DeliveryStatus.PICKING);
      const updated = await service.assign(ORDER_1_ID, { assignedTo: ADMIN_USER.id }, MANAGER_HN);
      expect(updated.assignedTo).toBe(ADMIN_USER.id);
    });

    it.each([DeliveryStatus.DELIVERED, DeliveryStatus.FAILED])(
      'rejects assignment when order is in terminal status %s with 409 Conflict',
      async (status) => {
        seedDefaultOrder(status);
        await expect(
          service.assign(ORDER_1_ID, { assignedTo: DISPATCHER_HN_ID }, MANAGER_HN),
        ).rejects.toThrow(ConflictException);
      },
    );

    it('rejects assigning user from another branch or inactive user', async () => {
      seedDefaultOrder(DeliveryStatus.PENDING);
      await expect(
        service.assign(ORDER_1_ID, { assignedTo: DISPATCHER_HCM_ID }, MANAGER_HN),
      ).rejects.toThrow(BadRequestException);

      users.get(DISPATCHER_HN_ID)!.isActive = false;
      await expect(
        service.assign(ORDER_1_ID, { assignedTo: DISPATCHER_HN_ID }, MANAGER_HN),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects assigning when caller belongs to another branch with 403 Forbidden', async () => {
      const order = seedDefaultOrder(DeliveryStatus.PENDING);
      order.branchId = BRANCH_HCM_ID;
      await expect(
        service.assign(ORDER_1_ID, { assignedTo: DISPATCHER_HCM_ID }, MANAGER_HN),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('updateStatus — State Machine & Inventory Consistency', () => {
    it('PENDING -> PICKING keeps stock unchanged and logs history', async () => {
      seedDefaultOrder(DeliveryStatus.PENDING, 10);
      const res = await service.updateStatus(
        ORDER_1_ID,
        { status: DeliveryStatus.PICKING, note: 'Picking started', version: 1 },
        DISPATCHER_HN,
      );

      expect(res.status).toBe(DeliveryStatus.PICKING);
      expect(res.version).toBe(2);
      expect(batches.get(BATCH_A_ID)!.quantityOnHand).toBe(50);
      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(10);
      expect(movements).toHaveLength(0);
      expect(res.statusHistories.at(-1)).toMatchObject({
        fromStatus: DeliveryStatus.PENDING,
        toStatus: DeliveryStatus.PICKING,
        note: 'Picking started',
      });
      expect(inventoryService.invalidateBranchSummaryCache).not.toHaveBeenCalled();
      expect(realtimeService.emitDeliveryStatusUpdated).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: ORDER_1_ID,
          orderCode: 'DO-20261219-0001',
          branchId: BRANCH_HN_ID,
          fromStatus: DeliveryStatus.PENDING,
          toStatus: DeliveryStatus.PICKING,
          changedBy: DISPATCHER_HN.id,
          updatedAt: res.updatedAt,
          note: 'Picking started',
          failedReason: null,
        }),
      );
      expect(realtimeService.emitInventoryUpdated).not.toHaveBeenCalled();
      expect(prisma.$transaction.mock.invocationCallOrder[0]).toBeLessThan(
        realtimeService.emitDeliveryStatusUpdated.mock.invocationCallOrder[0],
      );
    });

    it('PENDING -> FAILED releases reserved quantity and saves failedReason', async () => {
      seedDefaultOrder(DeliveryStatus.PENDING, 10);
      const res = await service.updateStatus(
        ORDER_1_ID,
        { status: DeliveryStatus.FAILED, failedReason: 'Customer cancelled' },
        MANAGER_HN,
      );

      expect(res.status).toBe(DeliveryStatus.FAILED);
      expect(res.failedReason).toBe('Customer cancelled');
      expect(batches.get(BATCH_A_ID)!.quantityOnHand).toBe(50);
      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(0);
      expect(batches.get(BATCH_A_ID)!.version).toBe(2);
      expect(movements).toHaveLength(0);
      expect(inventoryService.invalidateBranchSummaryCache).toHaveBeenCalledWith(BRANCH_HN_ID);
      expect(realtimeService.emitDeliveryStatusUpdated).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: ORDER_1_ID,
          fromStatus: DeliveryStatus.PENDING,
          toStatus: DeliveryStatus.FAILED,
          failedReason: 'Customer cancelled',
        }),
      );
      expect(realtimeService.emitInventoryUpdated).toHaveBeenCalledWith(
        expect.objectContaining({
          branchId: BRANCH_HN_ID,
          action: 'ORDER_RELEASE',
          productIds: [PRODUCT_1_ID],
          batchIds: [BATCH_A_ID],
          referenceId: ORDER_1_ID,
        }),
      );
    });

    it('PICKING -> SHIPPING exports stock and records EXPORT movement', async () => {
      seedDefaultOrder(DeliveryStatus.PICKING, 10);
      const res = await service.updateStatus(
        ORDER_1_ID,
        { status: DeliveryStatus.SHIPPING, note: 'Handed to driver' },
        DISPATCHER_HN,
      );

      expect(res.status).toBe(DeliveryStatus.SHIPPING);
      expect(batches.get(BATCH_A_ID)!.quantityOnHand).toBe(40);
      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(0);
      expect(batches.get(BATCH_A_ID)!.version).toBe(2);
      expect(movements).toHaveLength(1);
      expect(movements[0]).toMatchObject({
        branchId: BRANCH_HN_ID,
        productId: PRODUCT_1_ID,
        batchId: BATCH_A_ID,
        type: StockMovementType.EXPORT,
        quantityDelta: -10,
        balanceBefore: 50,
        balanceAfter: 40,
        referenceType: 'DELIVERY_ORDER',
        referenceId: ORDER_1_ID,
        createdBy: DISPATCHER_HN_ID,
      });
      expect(inventoryService.invalidateBranchSummaryCache).toHaveBeenCalledWith(BRANCH_HN_ID);
      expect(realtimeService.emitDeliveryStatusUpdated).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: ORDER_1_ID,
          fromStatus: DeliveryStatus.PICKING,
          toStatus: DeliveryStatus.SHIPPING,
          changedBy: DISPATCHER_HN.id,
        }),
      );
      expect(realtimeService.emitInventoryUpdated).toHaveBeenCalledWith(
        expect.objectContaining({
          branchId: BRANCH_HN_ID,
          action: 'ORDER_EXPORT',
          productIds: [PRODUCT_1_ID],
          batchIds: [BATCH_A_ID],
          referenceId: ORDER_1_ID,
        }),
      );
    });

    it('PICKING -> FAILED releases reserved quantity and saves failedReason', async () => {
      seedDefaultOrder(DeliveryStatus.PICKING, 10);
      const res = await service.updateStatus(
        ORDER_1_ID,
        { status: DeliveryStatus.FAILED, failedReason: 'Damaged before dispatch' },
        MANAGER_HN,
      );

      expect(res.status).toBe(DeliveryStatus.FAILED);
      expect(res.failedReason).toBe('Damaged before dispatch');
      expect(batches.get(BATCH_A_ID)!.quantityOnHand).toBe(50);
      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(0);
      expect(movements).toHaveLength(0);
      expect(inventoryService.invalidateBranchSummaryCache).toHaveBeenCalledWith(BRANCH_HN_ID);
      expect(realtimeService.emitInventoryUpdated).toHaveBeenCalledWith(
        expect.objectContaining({
          branchId: BRANCH_HN_ID,
          action: 'ORDER_RELEASE',
          referenceId: ORDER_1_ID,
        }),
      );
    });

    it('SHIPPING -> DELIVERED keeps stock unchanged and logs history', async () => {
      batches.get(BATCH_A_ID)!.quantityOnHand = 40;
      batches.get(BATCH_A_ID)!.quantityReserved = 0;
      seedDefaultOrder(DeliveryStatus.SHIPPING, 10);

      const res = await service.updateStatus(
        ORDER_1_ID,
        { status: DeliveryStatus.DELIVERED, note: 'Signed by recipient' },
        DISPATCHER_HN,
      );

      expect(res.status).toBe(DeliveryStatus.DELIVERED);
      expect(batches.get(BATCH_A_ID)!.quantityOnHand).toBe(40);
      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(0);
      expect(movements).toHaveLength(0);
      expect(inventoryService.invalidateBranchSummaryCache).not.toHaveBeenCalled();
      expect(realtimeService.emitDeliveryStatusUpdated).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: ORDER_1_ID,
          fromStatus: DeliveryStatus.SHIPPING,
          toStatus: DeliveryStatus.DELIVERED,
        }),
      );
      expect(realtimeService.emitInventoryUpdated).not.toHaveBeenCalled();
    });

    it('SHIPPING -> FAILED defaults restock=true, restores on_hand, records RETURN movement', async () => {
      batches.get(BATCH_A_ID)!.quantityOnHand = 40;
      batches.get(BATCH_A_ID)!.quantityReserved = 0;
      seedDefaultOrder(DeliveryStatus.SHIPPING, 10);

      const res = await service.updateStatus(
        ORDER_1_ID,
        { status: DeliveryStatus.FAILED, failedReason: 'Recipient unreachable' },
        DISPATCHER_HN,
      );

      expect(res.status).toBe(DeliveryStatus.FAILED);
      expect(res.failedReason).toBe('Recipient unreachable');
      expect(batches.get(BATCH_A_ID)!.quantityOnHand).toBe(50);
      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(0);
      expect(movements).toHaveLength(1);
      expect(movements[0]).toMatchObject({
        type: StockMovementType.RETURN,
        quantityDelta: 10,
        balanceBefore: 40,
        balanceAfter: 50,
        referenceType: 'DELIVERY_ORDER',
        referenceId: ORDER_1_ID,
      });
      expect(inventoryService.invalidateBranchSummaryCache).toHaveBeenCalledWith(BRANCH_HN_ID);
      expect(realtimeService.emitInventoryUpdated).toHaveBeenCalledWith(
        expect.objectContaining({
          branchId: BRANCH_HN_ID,
          action: 'ORDER_RETURN',
          productIds: [PRODUCT_1_ID],
          batchIds: [BATCH_A_ID],
          referenceId: ORDER_1_ID,
        }),
      );
    });

    it('SHIPPING -> FAILED with restock=false leaves stock unchanged and writes no RETURN movement', async () => {
      batches.get(BATCH_A_ID)!.quantityOnHand = 40;
      batches.get(BATCH_A_ID)!.quantityReserved = 0;
      seedDefaultOrder(DeliveryStatus.SHIPPING, 10);

      const res = await service.updateStatus(
        ORDER_1_ID,
        {
          status: DeliveryStatus.FAILED,
          failedReason: 'Goods destroyed in transit',
          restock: false,
        },
        MANAGER_HN,
      );

      expect(res.status).toBe(DeliveryStatus.FAILED);
      expect(res.failedReason).toBe('Goods destroyed in transit');
      expect(batches.get(BATCH_A_ID)!.quantityOnHand).toBe(40);
      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(0);
      expect(movements).toHaveLength(0);
      expect(inventoryService.invalidateBranchSummaryCache).not.toHaveBeenCalled();
      expect(realtimeService.emitDeliveryStatusUpdated).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: ORDER_1_ID,
          fromStatus: DeliveryStatus.SHIPPING,
          toStatus: DeliveryStatus.FAILED,
          failedReason: 'Goods destroyed in transit',
        }),
      );
      expect(realtimeService.emitInventoryUpdated).not.toHaveBeenCalled();
    });

    it('requires failedReason when transitioning to FAILED', async () => {
      seedDefaultOrder(DeliveryStatus.PENDING, 10);
      await expect(
        service.updateStatus(ORDER_1_ID, { status: DeliveryStatus.FAILED }, MANAGER_HN),
      ).rejects.toThrow(BadRequestException);
    });

    const invalidTransitions: Array<[DeliveryStatus, DeliveryStatus]> = [
      [DeliveryStatus.PENDING, DeliveryStatus.PENDING],
      [DeliveryStatus.PENDING, DeliveryStatus.SHIPPING],
      [DeliveryStatus.PENDING, DeliveryStatus.DELIVERED],
      [DeliveryStatus.PICKING, DeliveryStatus.PENDING],
      [DeliveryStatus.PICKING, DeliveryStatus.PICKING],
      [DeliveryStatus.PICKING, DeliveryStatus.DELIVERED],
      [DeliveryStatus.SHIPPING, DeliveryStatus.PENDING],
      [DeliveryStatus.SHIPPING, DeliveryStatus.PICKING],
      [DeliveryStatus.SHIPPING, DeliveryStatus.SHIPPING],
      [DeliveryStatus.DELIVERED, DeliveryStatus.PENDING],
      [DeliveryStatus.DELIVERED, DeliveryStatus.PICKING],
      [DeliveryStatus.DELIVERED, DeliveryStatus.SHIPPING],
      [DeliveryStatus.DELIVERED, DeliveryStatus.DELIVERED],
      [DeliveryStatus.DELIVERED, DeliveryStatus.FAILED],
      [DeliveryStatus.FAILED, DeliveryStatus.PENDING],
      [DeliveryStatus.FAILED, DeliveryStatus.PICKING],
      [DeliveryStatus.FAILED, DeliveryStatus.SHIPPING],
      [DeliveryStatus.FAILED, DeliveryStatus.DELIVERED],
      [DeliveryStatus.FAILED, DeliveryStatus.FAILED],
    ];

    it.each(invalidTransitions)(
      'rejects invalid transition %s -> %s with 409 Conflict',
      async (from, to) => {
        seedDefaultOrder(from, 10);
        await expect(
          service.updateStatus(
            ORDER_1_ID,
            { status: to, failedReason: to === DeliveryStatus.FAILED ? 'Reason' : undefined },
            ADMIN_USER,
          ),
        ).rejects.toThrow(ConflictException);
        expect(realtimeService.emitDeliveryStatusUpdated).not.toHaveBeenCalled();
        expect(realtimeService.emitInventoryUpdated).not.toHaveBeenCalled();
      },
    );

    it('rejects optimistic version conflict with 409 Conflict', async () => {
      seedDefaultOrder(DeliveryStatus.PENDING, 10);
      orders.get(ORDER_1_ID)!.version = 3;

      await expect(
        service.updateStatus(
          ORDER_1_ID,
          { status: DeliveryStatus.PICKING, version: 2 },
          MANAGER_HN,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('prevents concurrent double-transition using version check (409 Conflict)', async () => {
      seedDefaultOrder(DeliveryStatus.PICKING, 10);

      const results = await Promise.allSettled([
        service.updateStatus(
          ORDER_1_ID,
          { status: DeliveryStatus.SHIPPING, version: 1 },
          DISPATCHER_HN,
        ),
        service.updateStatus(
          ORDER_1_ID,
          { status: DeliveryStatus.SHIPPING, version: 1 },
          MANAGER_HN,
        ),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      );
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0].reason).toBeInstanceOf(ConflictException);
      expect(batches.get(BATCH_A_ID)!.quantityOnHand).toBe(40);
      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(0);
      expect(movements).toHaveLength(1);
    });

    it('rejects PICKING -> SHIPPING when reserved or on_hand is insufficient (409 Conflict)', async () => {
      seedDefaultOrder(DeliveryStatus.PICKING, 10);
      batches.get(BATCH_A_ID)!.quantityReserved = 5;

      await expect(
        service.updateStatus(ORDER_1_ID, { status: DeliveryStatus.SHIPPING }, MANAGER_HN),
      ).rejects.toThrow(ConflictException);
    });

    it('maintains 100% stock & history consistency across full create -> PICKING -> SHIPPING -> FAILED(restock)', async () => {
      batches.get(BATCH_A_ID)!.quantityOnHand = 50;
      batches.get(BATCH_A_ID)!.quantityReserved = 0;

      const created = await service.create(
        {
          branchId: BRANCH_HN_ID,
          recipientName: 'Full Cycle',
          recipientPhone: '0912345678',
          deliveryAddress: 'Ha Noi',
          items: [{ productId: PRODUCT_1_ID, batchId: BATCH_A_ID, quantity: 20 }],
        },
        DISPATCHER_HN,
      );
      expect(batches.get(BATCH_A_ID)!.quantityOnHand).toBe(50);
      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(20);

      await service.updateStatus(
        created.id,
        { status: DeliveryStatus.PICKING, version: 1 },
        DISPATCHER_HN,
      );
      await service.updateStatus(
        created.id,
        { status: DeliveryStatus.SHIPPING, version: 2 },
        DISPATCHER_HN,
      );
      expect(batches.get(BATCH_A_ID)!.quantityOnHand).toBe(30);
      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(0);

      const failed = await service.updateStatus(
        created.id,
        { status: DeliveryStatus.FAILED, failedReason: 'Returned', version: 3 },
        MANAGER_HN,
      );
      expect(batches.get(BATCH_A_ID)!.quantityOnHand).toBe(50);
      expect(batches.get(BATCH_A_ID)!.quantityReserved).toBe(0);

      const netDelta = movements.reduce((sum, m) => sum + m.quantityDelta, 0);
      expect(netDelta).toBe(0);
      expect(failed.statusHistories.map((h) => [h.fromStatus, h.toStatus])).toEqual([
        [null, DeliveryStatus.PENDING],
        [DeliveryStatus.PENDING, DeliveryStatus.PICKING],
        [DeliveryStatus.PICKING, DeliveryStatus.SHIPPING],
        [DeliveryStatus.SHIPPING, DeliveryStatus.FAILED],
      ]);
    });
  });

  describe('RBAC, BranchScopeGuard & DTO validation', () => {
    const reflector = new Reflector();
    const rolesGuard = new RolesGuard(reflector);
    const branchScopeGuard = new BranchScopeGuard(reflector);

    it('restricts assign and listAssignees endpoints to ADMIN and WAREHOUSE_MANAGER', () => {
      for (const handler of [
        DeliveryOrdersController.prototype.assign,
        DeliveryOrdersController.prototype.listAssignees,
      ]) {
        expect(rolesGuard.canActivate(createMockContext(DeliveryOrdersController, handler, ADMIN_USER))).toBe(true);
        expect(rolesGuard.canActivate(createMockContext(DeliveryOrdersController, handler, MANAGER_HN))).toBe(true);
        expect(() =>
          rolesGuard.canActivate(createMockContext(DeliveryOrdersController, handler, DISPATCHER_HN)),
        ).toThrow(ForbiddenException);
      }
    });

    it('allows ADMIN, WAREHOUSE_MANAGER, DISPATCHER on create and updateStatus', () => {
      for (const handler of [
        DeliveryOrdersController.prototype.create,
        DeliveryOrdersController.prototype.updateStatus,
      ]) {
        for (const user of [ADMIN_USER, MANAGER_HN, DISPATCHER_HN]) {
          expect(rolesGuard.canActivate(createMockContext(DeliveryOrdersController, handler, user))).toBe(true);
        }
      }
    });

    it('enforces BranchScopeGuard on GET /delivery-orders, GET /delivery-orders/assignees and POST /delivery-orders', () => {
      expect(() =>
        branchScopeGuard.canActivate(
          createMockContext(DeliveryOrdersController, DeliveryOrdersController.prototype.findAll, DISPATCHER_HN, {
            query: { branchId: BRANCH_HCM_ID },
          }),
        ),
      ).toThrow(ForbiddenException);

      expect(() =>
        branchScopeGuard.canActivate(
          createMockContext(DeliveryOrdersController, DeliveryOrdersController.prototype.listAssignees, MANAGER_HN, {
            query: { branchId: BRANCH_HCM_ID },
          }),
        ),
      ).toThrow(ForbiddenException);

      expect(() =>
        branchScopeGuard.canActivate(
          createMockContext(DeliveryOrdersController, DeliveryOrdersController.prototype.create, MANAGER_HN, {
            body: { branchId: BRANCH_HCM_ID },
          }),
        ),
      ).toThrow(ForbiddenException);

      expect(() =>
        branchScopeGuard.canActivate(
          createMockContext(DeliveryOrdersController, DeliveryOrdersController.prototype.create, MANAGER_HN, {
            body: {},
          }),
        ),
      ).toThrow(ForbiddenException);
    });

    it('validates DTOs cleanly', async () => {
      const badCreate = plainToInstance(CreateDeliveryOrderDto, {
        branchId: 'not-a-uuid',
        recipientName: '   ',
        recipientPhone: '',
        deliveryAddress: 'HN',
        items: [],
      });
      const createErrors = await validate(badCreate);
      expect(createErrors.length).toBeGreaterThan(0);

      const badAssign = plainToInstance(AssignDeliveryOrderDto, { assignedTo: 'invalid' });
      expect((await validate(badAssign)).length).toBeGreaterThan(0);

      const badStatus = plainToInstance(UpdateDeliveryOrderStatusDto, { status: 'UNKNOWN', version: 0 });
      expect((await validate(badStatus)).length).toBeGreaterThan(0);

      const badAssigneesQuery = plainToInstance(QueryDeliveryAssigneesDto, { branchId: 'invalid' });
      expect((await validate(badAssigneesQuery)).length).toBeGreaterThan(0);
    });
  });
});
