import {
  BadRequestException,
  ConflictException,
  ExecutionContext,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { StockMovementType, UserRole } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuthUser, BranchScopeGuard, RolesGuard } from '../auth';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime';
import { RedisService } from '../redis/redis.service';
import { BatchesController } from './batches.controller';
import { AdjustInventoryDto } from './dto/adjust-inventory.dto';
import { ExportInventoryDto } from './dto/export-inventory.dto';
import { ImportInventoryDto } from './dto/import-inventory.dto';
import { QueryBatchesDto } from './dto/query-batches.dto';
import { QueryInventorySummaryDto } from './dto/query-inventory-summary.dto';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';

const BRANCH_HN_ID = '11111111-1111-1111-1111-111111111111';
const BRANCH_HCM_ID = '22222222-2222-2222-2222-222222222222';
const PRODUCT_ID = '33333333-3333-3333-3333-333333333333';
const BATCH_1_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const BATCH_2_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

const ADMIN_USER: AuthUser = {
  id: 'admin-id',
  email: 'admin@logistics.local',
  fullName: 'System Admin',
  role: UserRole.ADMIN,
  branchId: null,
  branch: null,
};

const MANAGER_HN: AuthUser = {
  id: 'mgr-hn-id',
  email: 'manager.hn@logistics.local',
  fullName: 'Manager HN',
  role: UserRole.WAREHOUSE_MANAGER,
  branchId: BRANCH_HN_ID,
  branch: { id: BRANCH_HN_ID, code: 'WH-HN-01', name: 'Kho Tổng Hà Nội' },
};

const DISPATCHER_HN: AuthUser = {
  id: 'disp-hn-id',
  email: 'dispatcher.hn@logistics.local',
  fullName: 'Dispatcher HN',
  role: UserRole.DISPATCHER,
  branchId: BRANCH_HN_ID,
  branch: { id: BRANCH_HN_ID, code: 'WH-HN-01', name: 'Kho Tổng Hà Nội' },
};

const MANAGER_NO_BRANCH: AuthUser = {
  id: 'mgr-no-branch-id',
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

function makeDateStr(daysFromToday: number): string {
  return makeDate(daysFromToday).toISOString().slice(0, 10);
}

function makeBatchRecord(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-12-19T00:00:00.000Z');
  return {
    id: BATCH_1_ID,
    branchId: BRANCH_HN_ID,
    productId: PRODUCT_ID,
    batchNumber: 'LOT-001',
    importedAt: now,
    manufacturedAt: makeDate(-10),
    expiredAt: makeDate(30),
    initialQuantity: 100,
    quantityOnHand: 100,
    quantityReserved: 0,
    version: 1,
    createdAt: now,
    updatedAt: now,
    branch: { id: BRANCH_HN_ID, code: 'WH-HN-01', name: 'Kho Tổng Hà Nội' },
    product: {
      id: PRODUCT_ID,
      sku: 'SKU-MILK-001',
      name: 'Sữa tươi',
      unit: 'thùng',
      minStockThreshold: 20,
    },
    ...overrides,
  };
}

function makeMovementRecord(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-12-19T00:00:00.000Z');
  return {
    id: 'mov-1',
    branchId: BRANCH_HN_ID,
    productId: PRODUCT_ID,
    batchId: BATCH_1_ID,
    type: StockMovementType.IMPORT,
    quantityDelta: 10,
    balanceBefore: 0,
    balanceAfter: 10,
    referenceType: 'MANUAL',
    referenceId: null,
    note: null,
    createdBy: MANAGER_HN.id,
    createdAt: now,
    branch: { id: BRANCH_HN_ID, code: 'WH-HN-01', name: 'Kho Tổng Hà Nội' },
    product: { id: PRODUCT_ID, sku: 'SKU-MILK-001', name: 'Sữa tươi', unit: 'thùng' },
    batch: { id: BATCH_1_ID, batchNumber: 'LOT-001', expiredAt: makeDate(30) },
    creator: {
      id: MANAGER_HN.id,
      fullName: MANAGER_HN.fullName,
      email: MANAGER_HN.email,
      role: MANAGER_HN.role,
    },
    ...overrides,
  };
}

function createMockContext(
  controller: object,
  handler: object,
  user: AuthUser,
  req: { params?: Record<string, unknown>; query?: Record<string, unknown>; body?: Record<string, unknown> } = {},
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

describe('InventoryService', () => {
  let service: InventoryService;
  let realtimeService: {
    emitInventoryUpdated: jest.Mock;
    emitDeliveryCreated: jest.Mock;
    emitDeliveryStatusUpdated: jest.Mock;
    emitReportStatusUpdated: jest.Mock;
  };
  let redisPipeline: {
    incr: jest.Mock;
    expire: jest.Mock;
    exec: jest.Mock;
  };
  let redisClient: {
    get: jest.Mock;
    set: jest.Mock;
    pipeline: jest.Mock;
  };
  let tx: {
    branch: { findUnique: jest.Mock };
    product: { findUnique: jest.Mock };
    productBatch: { create: jest.Mock; update: jest.Mock };
    stockMovement: { create: jest.Mock };
    $queryRaw: jest.Mock;
  };
  let prisma: {
    $queryRaw: jest.Mock;
    $transaction: jest.Mock;
    productBatch: {
      findMany: jest.Mock;
      count: jest.Mock;
      findUnique: jest.Mock;
    };
    stockMovement: {
      findMany: jest.Mock;
      count: jest.Mock;
    };
  };

  beforeEach(async () => {
    redisPipeline = {
      incr: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };
    redisClient = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue('OK'),
      pipeline: jest.fn().mockReturnValue(redisPipeline),
    };

    tx = {
      branch: { findUnique: jest.fn() },
      product: { findUnique: jest.fn() },
      productBatch: { create: jest.fn(), update: jest.fn() },
      stockMovement: { create: jest.fn() },
      $queryRaw: jest.fn(),
    };

    prisma = {
      $queryRaw: jest.fn(),
      $transaction: jest.fn(async (callback: (trx: typeof tx) => unknown) => callback(tx)),
      productBatch: {
        findMany: jest.fn(),
        count: jest.fn(),
        findUnique: jest.fn(),
      },
      stockMovement: {
        findMany: jest.fn(),
        count: jest.fn(),
      },
    };

    realtimeService = {
      emitInventoryUpdated: jest.fn().mockReturnValue(true),
      emitDeliveryCreated: jest.fn().mockReturnValue(true),
      emitDeliveryStatusUpdated: jest.fn().mockReturnValue(true),
      emitReportStatusUpdated: jest.fn().mockReturnValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryService,
        { provide: PrismaService, useValue: prisma },
        { provide: RedisService, useValue: { getClient: () => redisClient } },
        { provide: RealtimeService, useValue: realtimeService },
        {
          provide: ConfigService,
          useValue: { get: (_key: string, defaultVal?: string) => defaultVal },
        },
      ],
    }).compile();

    service = module.get<InventoryService>(InventoryService);
  });

  describe('getSummary & Redis caching', () => {
    it('queries view on cache miss, caches result, and serves cache hit', async () => {
      const nearestDate = makeDate(15);
      prisma.$queryRaw
        .mockResolvedValueOnce([
          {
            branch_id: BRANCH_HN_ID,
            branch_code: 'WH-HN-01',
            branch_name: 'Kho Tổng Hà Nội',
            product_id: PRODUCT_ID,
            sku: 'SKU-MILK-001',
            name: 'Sữa tươi',
            unit: 'thùng',
            min_stock_threshold: 20,
            total_on_hand: BigInt(15),
            total_reserved: BigInt(5),
            total_available: BigInt(10),
            nearest_expired_at: nearestDate,
            active_batch_count: BigInt(1),
          },
        ])
        .mockResolvedValueOnce([{ total: 1 }]);

      redisClient.get
        .mockResolvedValueOnce('2')
        .mockResolvedValueOnce(null);

      const first = await service.getSummary(
        plainToInstance(QueryInventorySummaryDto, { page: '1', limit: '20', lowStockOnly: 'true' }),
        MANAGER_HN,
      );

      expect(first.total).toBe(1);
      expect(first.data[0]).toEqual({
        branchId: BRANCH_HN_ID,
        branchCode: 'WH-HN-01',
        branchName: 'Kho Tổng Hà Nội',
        productId: PRODUCT_ID,
        sku: 'SKU-MILK-001',
        name: 'Sữa tươi',
        unit: 'thùng',
        minStockThreshold: 20,
        totalOnHand: 15,
        totalReserved: 5,
        totalAvailable: 10,
        nearestExpiredAt: makeDateStr(15),
        activeBatchCount: 1,
        isLowStock: true,
      });
      expect(redisClient.set).toHaveBeenCalledTimes(1);
      expect(redisClient.set.mock.calls[0][0]).toContain(`inventory:summary:${BRANCH_HN_ID}:v2:`);

      redisClient.get
        .mockResolvedValueOnce('2')
        .mockResolvedValueOnce(JSON.stringify(first));

      const second = await service.getSummary(
        plainToInstance(QueryInventorySummaryDto, { page: '1', limit: '20', lowStockOnly: 'true' }),
        MANAGER_HN,
      );
      expect(second).toEqual(first);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    });

    it('falls back gracefully to PostgreSQL when Redis throws', async () => {
      redisClient.get.mockRejectedValue(new Error('Redis down'));
      prisma.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([{ total: 0 }]);

      const result = await service.getSummary({ page: 1, limit: 20 }, MANAGER_HN);
      expect(result).toEqual({ data: [], total: 0, page: 1, limit: 20 });
    });

    it('blocks non-ADMIN from querying another branch summary', async () => {
      await expect(
        service.getSummary({ page: 1, limit: 20, branchId: BRANCH_HCM_ID }, MANAGER_HN),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('findBatches & findBatchById', () => {
    it('returns FEFO-ordered batches with quantityAvailable and expiringWithinDays filter', async () => {
      prisma.productBatch.findMany.mockResolvedValueOnce([
        makeBatchRecord({ quantityOnHand: 25, quantityReserved: 5 }),
      ]);
      prisma.productBatch.count.mockResolvedValueOnce(1);

      const query = plainToInstance(QueryBatchesDto, {
        page: '1',
        limit: '10',
        expiringWithinDays: '30',
      });
      const result = await service.findBatches(query, MANAGER_HN);

      expect(prisma.productBatch.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            branchId: BRANCH_HN_ID,
            quantityOnHand: { gt: 0 },
            expiredAt: { lte: expect.any(Date) },
          }),
          orderBy: [{ expiredAt: 'asc' }, { createdAt: 'asc' }],
        }),
      );
      expect(result.data[0].quantityAvailable).toBe(20);
    });

    it('enforces branch scope on GET /batches/:id', async () => {
      prisma.productBatch.findUnique.mockResolvedValueOnce(null);
      await expect(service.findBatchById('missing-id', MANAGER_HN)).rejects.toThrow(
        NotFoundException,
      );

      prisma.productBatch.findUnique.mockResolvedValueOnce(
        makeBatchRecord({ branchId: BRANCH_HCM_ID }),
      );
      await expect(service.findBatchById(BATCH_1_ID, MANAGER_HN)).rejects.toThrow(
        ForbiddenException,
      );

      prisma.productBatch.findUnique.mockResolvedValueOnce(
        makeBatchRecord({ branchId: BRANCH_HCM_ID }),
      );
      await expect(service.findBatchById(BATCH_1_ID, ADMIN_USER)).resolves.toMatchObject({
        branchId: BRANCH_HCM_ID,
      });
    });
  });

  describe('importStock', () => {
    it('creates a new batch, records IMPORT movement, and invalidates branch cache', async () => {
      const expStr = makeDateStr(60);
      tx.branch.findUnique.mockResolvedValue({ id: BRANCH_HN_ID, isActive: true });
      tx.product.findUnique.mockResolvedValue({ id: PRODUCT_ID, isActive: true });
      tx.$queryRaw.mockResolvedValue([]);
      tx.productBatch.create.mockResolvedValue(
        makeBatchRecord({ initialQuantity: 50, quantityOnHand: 50, expiredAt: makeDate(60) }),
      );
      tx.stockMovement.create.mockResolvedValue(
        makeMovementRecord({ quantityDelta: 50, balanceBefore: 0, balanceAfter: 50 }),
      );

      const res = await service.importStock(
        {
          branchId: BRANCH_HN_ID,
          productId: PRODUCT_ID,
          batchNumber: '  lot-new  ',
          quantity: 50,
          expiredAt: expStr,
        },
        MANAGER_HN,
      );

      expect(res.created).toBe(true);
      expect(tx.productBatch.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ batchNumber: 'LOT-NEW', quantityOnHand: 50 }),
        }),
      );
      expect(tx.stockMovement.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            type: StockMovementType.IMPORT,
            quantityDelta: 50,
            balanceBefore: 0,
            balanceAfter: 50,
            referenceType: 'MANUAL',
          }),
        }),
      );
      expect(redisPipeline.incr).toHaveBeenCalledWith(`inventory:summary:version:${BRANCH_HN_ID}`);
      expect(redisPipeline.incr).toHaveBeenCalledWith('inventory:summary:version:all');
      expect(redisPipeline.exec).toHaveBeenCalledTimes(1);
      expect(realtimeService.emitInventoryUpdated).toHaveBeenCalledTimes(1);
      expect(realtimeService.emitInventoryUpdated).toHaveBeenCalledWith(
        expect.objectContaining({
          branchId: BRANCH_HN_ID,
          action: 'IMPORT',
          productIds: [PRODUCT_ID],
          batchIds: [BATCH_1_ID],
          updatedBy: MANAGER_HN.id,
          referenceId: 'mov-1',
        }),
      );
      expect(prisma.$transaction.mock.invocationCallOrder[0]).toBeLessThan(
        realtimeService.emitInventoryUpdated.mock.invocationCallOrder[0],
      );
    });

    it('merges into existing batch and rejects mismatched expiration date', async () => {
      const expDate = makeDate(45);
      const expStr = makeDateStr(45);
      tx.branch.findUnique.mockResolvedValue({ id: BRANCH_HN_ID, isActive: true });
      tx.product.findUnique.mockResolvedValue({ id: PRODUCT_ID, isActive: true });
      tx.$queryRaw.mockResolvedValue([
        {
          id: BATCH_1_ID,
          branch_id: BRANCH_HN_ID,
          product_id: PRODUCT_ID,
          batch_number: 'LOT-001',
          manufactured_at: null,
          expired_at: expDate,
          quantity_on_hand: 20,
          quantity_reserved: 5,
          version: 1,
        },
      ]);

      await expect(
        service.importStock(
          {
            branchId: BRANCH_HN_ID,
            productId: PRODUCT_ID,
            batchNumber: 'LOT-001',
            quantity: 10,
            expiredAt: makeDateStr(60),
          },
          MANAGER_HN,
        ),
      ).rejects.toThrow(ConflictException);

      tx.productBatch.update.mockResolvedValue(
        makeBatchRecord({ quantityOnHand: 30, quantityReserved: 5, version: 2, expiredAt: expDate }),
      );
      tx.stockMovement.create.mockResolvedValue(
        makeMovementRecord({ quantityDelta: 10, balanceBefore: 20, balanceAfter: 30 }),
      );

      const merged = await service.importStock(
        {
          branchId: BRANCH_HN_ID,
          productId: PRODUCT_ID,
          batchNumber: 'LOT-001',
          quantity: 10,
          expiredAt: expStr,
        },
        MANAGER_HN,
      );

      expect(merged.created).toBe(false);
      expect(merged.batch.quantityOnHand).toBe(30);
      expect(realtimeService.emitInventoryUpdated).toHaveBeenCalledTimes(1);
      expect(realtimeService.emitInventoryUpdated).toHaveBeenCalledWith(
        expect.objectContaining({
          branchId: BRANCH_HN_ID,
          action: 'IMPORT',
          batchIds: [BATCH_1_ID],
        }),
      );
      expect(tx.productBatch.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: BATCH_1_ID },
          data: expect.objectContaining({
            quantityOnHand: 30,
            version: { increment: 1 },
          }),
        }),
      );
    });

    it('rejects past expiration dates and invalid manufacturing date order', async () => {
      await expect(
        service.importStock(
          {
            branchId: BRANCH_HN_ID,
            productId: PRODUCT_ID,
            batchNumber: 'LOT-OLD',
            quantity: 10,
            expiredAt: makeDateStr(-1),
          },
          MANAGER_HN,
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.importStock(
          {
            branchId: BRANCH_HN_ID,
            productId: PRODUCT_ID,
            batchNumber: 'LOT-BAD',
            quantity: 10,
            expiredAt: makeDateStr(10),
            manufacturedAt: makeDateStr(20),
          },
          MANAGER_HN,
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('exportStock', () => {
    it('requires either batchId or productId', async () => {
      await expect(
        service.exportStock({ branchId: BRANCH_HN_ID, quantity: 5 }, MANAGER_HN),
      ).rejects.toThrow(BadRequestException);
    });

    it('allocates automatically in FEFO order and invalidates cache', async () => {
      tx.branch.findUnique.mockResolvedValue({ id: BRANCH_HN_ID });
      tx.product.findUnique.mockResolvedValue({ id: PRODUCT_ID });

      tx.$queryRaw
        .mockResolvedValueOnce([{ id: BATCH_1_ID }, { id: BATCH_2_ID }])
        .mockResolvedValueOnce([
          {
            id: BATCH_2_ID,
            branch_id: BRANCH_HN_ID,
            product_id: PRODUCT_ID,
            batch_number: 'LOT-EARLY',
            manufactured_at: null,
            expired_at: makeDate(10),
            quantity_on_hand: 6,
            quantity_reserved: 2,
            version: 1,
          },
          {
            id: BATCH_1_ID,
            branch_id: BRANCH_HN_ID,
            product_id: PRODUCT_ID,
            batch_number: 'LOT-LATE',
            manufactured_at: null,
            expired_at: makeDate(40),
            quantity_on_hand: 10,
            quantity_reserved: 0,
            version: 1,
          },
        ]);

      tx.productBatch.update.mockResolvedValue({});
      tx.stockMovement.create
        .mockResolvedValueOnce({ id: 'mov-early' })
        .mockResolvedValueOnce({ id: 'mov-late' });

      const result = await service.exportStock(
        { branchId: BRANCH_HN_ID, productId: PRODUCT_ID, quantity: 7 },
        MANAGER_HN,
      );

      expect(result.mode).toBe('FEFO');
      expect(result.totalExported).toBe(7);
      expect(result.allocations).toEqual([
        {
          batchId: BATCH_2_ID,
          batchNumber: 'LOT-EARLY',
          expiredAt: makeDateStr(10),
          quantity: 4,
          balanceBefore: 6,
          balanceAfter: 2,
          movementId: 'mov-early',
        },
        {
          batchId: BATCH_1_ID,
          batchNumber: 'LOT-LATE',
          expiredAt: makeDateStr(40),
          quantity: 3,
          balanceBefore: 10,
          balanceAfter: 7,
          movementId: 'mov-late',
        },
      ]);
      expect(redisPipeline.exec).toHaveBeenCalledTimes(1);
      expect(realtimeService.emitInventoryUpdated).toHaveBeenCalledTimes(1);
      expect(realtimeService.emitInventoryUpdated).toHaveBeenCalledWith(
        expect.objectContaining({
          branchId: BRANCH_HN_ID,
          action: 'EXPORT',
          productIds: [PRODUCT_ID],
          batchIds: [BATCH_2_ID, BATCH_1_ID],
          updatedBy: MANAGER_HN.id,
        }),
      );
      expect(prisma.$transaction.mock.invocationCallOrder[0]).toBeLessThan(
        realtimeService.emitInventoryUpdated.mock.invocationCallOrder[0],
      );
    });

    it('rejects export when available stock is insufficient (anti-negative stock)', async () => {
      tx.$queryRaw.mockResolvedValueOnce([
        {
          id: BATCH_1_ID,
          branch_id: BRANCH_HN_ID,
          product_id: PRODUCT_ID,
          batch_number: 'LOT-001',
          manufactured_at: null,
          expired_at: makeDate(20),
          quantity_on_hand: 10,
          quantity_reserved: 7,
          version: 1,
        },
      ]);

      await expect(
        service.exportStock(
          { branchId: BRANCH_HN_ID, batchId: BATCH_1_ID, quantity: 4 },
          MANAGER_HN,
        ),
      ).rejects.toThrow(ConflictException);
      expect(tx.productBatch.update).not.toHaveBeenCalled();
      expect(redisPipeline.exec).not.toHaveBeenCalled();
      expect(realtimeService.emitInventoryUpdated).not.toHaveBeenCalled();
    });
  });

  describe('adjustStock', () => {
    it('prevents negative stock and prevents dropping below reserved quantity', async () => {
      tx.$queryRaw.mockResolvedValueOnce([
        {
          id: BATCH_1_ID,
          branch_id: BRANCH_HN_ID,
          product_id: PRODUCT_ID,
          batch_number: 'LOT-001',
          manufactured_at: null,
          expired_at: makeDate(20),
          quantity_on_hand: 10,
          quantity_reserved: 6,
          version: 1,
        },
      ]);

      await expect(
        service.adjustStock(
          { batchId: BATCH_1_ID, quantityDelta: -11, note: 'Lost stock' },
          MANAGER_HN,
        ),
      ).rejects.toThrow(ConflictException);

      tx.$queryRaw.mockResolvedValueOnce([
        {
          id: BATCH_1_ID,
          branch_id: BRANCH_HN_ID,
          product_id: PRODUCT_ID,
          batch_number: 'LOT-001',
          manufactured_at: null,
          expired_at: makeDate(20),
          quantity_on_hand: 10,
          quantity_reserved: 6,
          version: 1,
        },
      ]);

      await expect(
        service.adjustStock(
          { batchId: BATCH_1_ID, quantityDelta: -5, note: 'Damaged items' },
          MANAGER_HN,
        ),
      ).rejects.toThrow(ConflictException);
      expect(realtimeService.emitInventoryUpdated).not.toHaveBeenCalled();
    });

    it('blocks non-ADMIN from adjusting another branch batch', async () => {
      tx.$queryRaw.mockResolvedValueOnce([
        {
          id: BATCH_1_ID,
          branch_id: BRANCH_HCM_ID,
          product_id: PRODUCT_ID,
          batch_number: 'LOT-HCM',
          manufactured_at: null,
          expired_at: makeDate(20),
          quantity_on_hand: 10,
          quantity_reserved: 0,
          version: 1,
        },
      ]);

      await expect(
        service.adjustStock(
          { batchId: BATCH_1_ID, quantityDelta: 5, note: 'Audit' },
          MANAGER_HN,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('adjusts batch, records ADJUSTMENT movement, and invalidates cache', async () => {
      tx.$queryRaw.mockResolvedValueOnce([
        {
          id: BATCH_1_ID,
          branch_id: BRANCH_HN_ID,
          product_id: PRODUCT_ID,
          batch_number: 'LOT-001',
          manufactured_at: null,
          expired_at: makeDate(20),
          quantity_on_hand: 10,
          quantity_reserved: 2,
          version: 3,
        },
      ]);
      tx.productBatch.update.mockResolvedValueOnce(
        makeBatchRecord({ quantityOnHand: 7, quantityReserved: 2, version: 4 }),
      );
      tx.stockMovement.create.mockResolvedValueOnce(
        makeMovementRecord({
          type: StockMovementType.ADJUSTMENT,
          quantityDelta: -3,
          balanceBefore: 10,
          balanceAfter: 7,
          note: 'Cycle count variance',
        }),
      );

      const res = await service.adjustStock(
        { batchId: BATCH_1_ID, quantityDelta: -3, note: '  Cycle count variance  ' },
        MANAGER_HN,
      );

      expect(res.batch.quantityOnHand).toBe(7);
      expect(res.movement.type).toBe(StockMovementType.ADJUSTMENT);
      expect(redisPipeline.exec).toHaveBeenCalledTimes(1);
      expect(realtimeService.emitInventoryUpdated).toHaveBeenCalledTimes(1);
      expect(realtimeService.emitInventoryUpdated).toHaveBeenCalledWith(
        expect.objectContaining({
          branchId: BRANCH_HN_ID,
          action: 'ADJUST',
          reason: 'Cycle count variance',
          productIds: [PRODUCT_ID],
          batchIds: [BATCH_1_ID],
          updatedBy: MANAGER_HN.id,
          referenceId: 'mov-1',
        }),
      );
      expect(prisma.$transaction.mock.invocationCallOrder[0]).toBeLessThan(
        realtimeService.emitInventoryUpdated.mock.invocationCallOrder[0],
      );
    });
  });

  describe('DTO validation & Guards', () => {
    it('validates DTO constraints for import, export, and adjust', async () => {
      const badAdjust = plainToInstance(AdjustInventoryDto, {
        batchId: BATCH_1_ID,
        quantityDelta: 0,
        note: '   ',
      });
      const adjustErrors = await validate(badAdjust);
      expect(adjustErrors.length).toBeGreaterThanOrEqual(2);

      const badImport = plainToInstance(ImportInventoryDto, {
        branchId: BRANCH_HN_ID,
        productId: PRODUCT_ID,
        batchNumber: 'LOT-1',
        quantity: 0,
        expiredAt: 'not-a-date',
      });
      const importErrors = await validate(badImport);
      expect(importErrors.length).toBeGreaterThanOrEqual(2);

      const badExport = plainToInstance(ExportInventoryDto, {
        branchId: BRANCH_HN_ID,
        quantity: -5,
      });
      const exportErrors = await validate(badExport);
      expect(exportErrors.length).toBeGreaterThanOrEqual(1);
    });

    it('enforces RolesGuard and BranchScopeGuard on inventory and batches controllers', () => {
      const reflector = new Reflector();
      const rolesGuard = new RolesGuard(reflector);
      const branchScopeGuard = new BranchScopeGuard(reflector);

      expect(() =>
        rolesGuard.canActivate(
          createMockContext(InventoryController, InventoryController.prototype.importStock, DISPATCHER_HN),
        ),
      ).toThrow(ForbiddenException);
      expect(() =>
        rolesGuard.canActivate(
          createMockContext(InventoryController, InventoryController.prototype.exportStock, DISPATCHER_HN),
        ),
      ).toThrow(ForbiddenException);
      expect(() =>
        rolesGuard.canActivate(
          createMockContext(InventoryController, InventoryController.prototype.adjustStock, DISPATCHER_HN),
        ),
      ).toThrow(ForbiddenException);

      expect(
        rolesGuard.canActivate(
          createMockContext(InventoryController, InventoryController.prototype.importStock, MANAGER_HN),
        ),
      ).toBe(true);

      expect(() =>
        branchScopeGuard.canActivate(
          createMockContext(InventoryController, InventoryController.prototype.importStock, MANAGER_HN, {
            body: { branchId: BRANCH_HCM_ID },
          }),
        ),
      ).toThrow(ForbiddenException);

      expect(() =>
        branchScopeGuard.canActivate(
          createMockContext(BatchesController, BatchesController.prototype.findAll, MANAGER_NO_BRANCH, {
            query: {},
          }),
        ),
      ).toThrow(ForbiddenException);

      expect(
        branchScopeGuard.canActivate(
          createMockContext(InventoryController, InventoryController.prototype.getSummary, ADMIN_USER, {
            query: { branchId: BRANCH_HCM_ID },
          }),
        ),
      ).toBe(true);
    });
  });
});
