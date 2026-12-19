import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, StockMovementType, UserRole } from '@prisma/client';
import { createHash } from 'crypto';
import { AuthUser } from '../auth';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime';
import { RedisService } from '../redis/redis.service';
import { AdjustInventoryDto } from './dto/adjust-inventory.dto';
import { ExportInventoryDto } from './dto/export-inventory.dto';
import { ImportInventoryDto } from './dto/import-inventory.dto';
import { QueryBatchesDto } from './dto/query-batches.dto';
import { QueryInventorySummaryDto } from './dto/query-inventory-summary.dto';
import { QueryMovementsDto } from './dto/query-movements.dto';
import {
  DEFAULT_INVENTORY_CACHE_TTL_SECONDS,
  DEFAULT_INVENTORY_VERSION_TTL_SECONDS,
  INVENTORY_CACHE_ALL_SCOPE,
  INVENTORY_SUMMARY_CACHE_PREFIX,
  INVENTORY_SUMMARY_VERSION_PREFIX,
  MOVEMENT_REFERENCE_TYPE_MANUAL,
} from './inventory.constants';
import {
  AdjustInventoryResult,
  BatchItem,
  ExportAllocationItem,
  ExportInventoryResult,
  ImportInventoryResult,
  InventorySummaryItem,
  LockedBatchRow,
  PaginatedResponse,
  StockMovementItem,
} from './inventory.types';

interface SummaryViewRow {
  branch_id: string;
  branch_code: string;
  branch_name: string;
  product_id: string;
  sku: string;
  name: string;
  unit: string;
  min_stock_threshold: number;
  total_on_hand: bigint | number | string;
  total_reserved: bigint | number | string;
  total_available: bigint | number | string;
  nearest_expired_at: Date | string | null;
  active_batch_count: bigint | number | string;
}

interface CountRow {
  total: number;
}

interface CandidateBatchIdRow {
  id: string;
}

const BATCH_INCLUDE = {
  branch: {
    select: {
      id: true,
      code: true,
      name: true,
    },
  },
  product: {
    select: {
      id: true,
      sku: true,
      name: true,
      unit: true,
      minStockThreshold: true,
    },
  },
} as const;

const MOVEMENT_INCLUDE = {
  branch: {
    select: {
      id: true,
      code: true,
      name: true,
    },
  },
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
    },
  },
  creator: {
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
    },
  },
} as const;

type BatchRecord = Prisma.ProductBatchGetPayload<{ include: typeof BATCH_INCLUDE }>;
type MovementRecord = Prisma.StockMovementGetPayload<{ include: typeof MOVEMENT_INCLUDE }>;

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);
  private readonly cacheTtlSeconds: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly realtimeService: RealtimeService,
    configService: ConfigService,
  ) {
    const configuredTtl = Number(
      configService.get<string>(
        'INVENTORY_CACHE_TTL_SECONDS',
        String(DEFAULT_INVENTORY_CACHE_TTL_SECONDS),
      ),
    );
    this.cacheTtlSeconds =
      Number.isFinite(configuredTtl) && configuredTtl > 0
        ? Math.floor(configuredTtl)
        : DEFAULT_INVENTORY_CACHE_TTL_SECONDS;
  }

  async getSummary(
    query: QueryInventorySummaryDto,
    currentUser: AuthUser,
  ): Promise<PaginatedResponse<InventorySummaryItem>> {
    const effectiveBranchId = this.resolveScopedBranchId(currentUser, query.branchId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;
    const search = query.search?.trim() || undefined;
    const lowStockOnly = query.lowStockOnly ?? false;

    const cacheKey = await this.buildSummaryCacheKey(effectiveBranchId, {
      page,
      limit,
      productId: query.productId ?? null,
      search: search ?? null,
      lowStockOnly,
    });

    const cached = await this.readSummaryCache(cacheKey);
    if (cached) {
      return cached;
    }

    const conditions: Prisma.Sql[] = [];

    if (effectiveBranchId) {
      conditions.push(Prisma.sql`v."branch_id" = ${effectiveBranchId}::uuid`);
    }
    if (query.productId) {
      conditions.push(Prisma.sql`v."product_id" = ${query.productId}::uuid`);
    }
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(Prisma.sql`(p."sku" ILIKE ${pattern} OR p."name" ILIKE ${pattern})`);
    }
    if (lowStockOnly) {
      conditions.push(Prisma.sql`v."total_available" < p."min_stock_threshold"`);
    }

    const whereClause =
      conditions.length > 0
        ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`
        : Prisma.empty;

    const [rows, countRows] = await Promise.all([
      this.prisma.$queryRaw<SummaryViewRow[]>(Prisma.sql`
        SELECT
          v."branch_id",
          br."code" AS "branch_code",
          br."name" AS "branch_name",
          v."product_id",
          p."sku",
          p."name",
          p."unit",
          p."min_stock_threshold",
          v."total_on_hand",
          v."total_reserved",
          v."total_available",
          v."nearest_expired_at",
          v."active_batch_count"
        FROM "v_branch_product_inventory" v
        INNER JOIN "products" p ON p."id" = v."product_id"
        INNER JOIN "branches" br ON br."id" = v."branch_id"
        ${whereClause}
        ORDER BY br."code" ASC, p."sku" ASC
        LIMIT ${limit} OFFSET ${offset}
      `),
      this.prisma.$queryRaw<CountRow[]>(Prisma.sql`
        SELECT COUNT(*)::int AS "total"
        FROM "v_branch_product_inventory" v
        INNER JOIN "products" p ON p."id" = v."product_id"
        INNER JOIN "branches" br ON br."id" = v."branch_id"
        ${whereClause}
      `),
    ]);

    const data: InventorySummaryItem[] = rows.map((row) => {
      const totalOnHand = Number(row.total_on_hand);
      const totalReserved = Number(row.total_reserved);
      const totalAvailable = Number(row.total_available);
      const minStockThreshold = Number(row.min_stock_threshold);

      return {
        branchId: row.branch_id,
        branchCode: row.branch_code,
        branchName: row.branch_name,
        productId: row.product_id,
        sku: row.sku,
        name: row.name,
        unit: row.unit,
        minStockThreshold,
        totalOnHand,
        totalReserved,
        totalAvailable,
        nearestExpiredAt: this.formatDateOnly(row.nearest_expired_at),
        activeBatchCount: Number(row.active_batch_count),
        isLowStock: totalAvailable < minStockThreshold,
      };
    });

    const response: PaginatedResponse<InventorySummaryItem> = {
      data,
      total: Number(countRows[0]?.total ?? 0),
      page,
      limit,
    };

    await this.writeSummaryCache(cacheKey, response);
    return response;
  }

  async findBatches(
    query: QueryBatchesDto,
    currentUser: AuthUser,
  ): Promise<PaginatedResponse<BatchItem>> {
    const effectiveBranchId = this.resolveScopedBranchId(currentUser, query.branchId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.ProductBatchWhereInput = {};

    if (effectiveBranchId) {
      where.branchId = effectiveBranchId;
    }
    if (query.productId) {
      where.productId = query.productId;
    }
    if (query.inStockOnly === true) {
      where.quantityOnHand = { gt: 0 };
    }
    if (query.expiringWithinDays !== undefined) {
      const cutoffDate = this.getUtcToday();
      cutoffDate.setUTCDate(cutoffDate.getUTCDate() + query.expiringWithinDays);
      where.expiredAt = { lte: cutoffDate };
      if (query.inStockOnly === undefined) {
        where.quantityOnHand = { gt: 0 };
      }
    }

    const search = query.search?.trim();
    if (search) {
      where.OR = [
        { batchNumber: { contains: search, mode: 'insensitive' } },
        { product: { sku: { contains: search, mode: 'insensitive' } } },
        { product: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const [rows, total] = await Promise.all([
      this.prisma.productBatch.findMany({
        where,
        include: BATCH_INCLUDE,
        orderBy: [{ expiredAt: 'asc' }, { createdAt: 'asc' }],
        skip,
        take: limit,
      }),
      this.prisma.productBatch.count({ where }),
    ]);

    return {
      data: rows.map((row) => this.mapBatch(row)),
      total,
      page,
      limit,
    };
  }

  async findBatchById(id: string, currentUser: AuthUser): Promise<BatchItem> {
    const batch = await this.prisma.productBatch.findUnique({
      where: { id },
      include: BATCH_INCLUDE,
    });

    if (!batch) {
      throw new NotFoundException('Batch not found');
    }

    this.assertBatchAccess(currentUser, batch.branchId);
    return this.mapBatch(batch);
  }

  async importStock(
    dto: ImportInventoryDto,
    currentUser: AuthUser,
  ): Promise<ImportInventoryResult> {
    const branchId = this.resolveRequiredBranchId(currentUser, dto.branchId);
    const batchNumber = dto.batchNumber.trim().toUpperCase();
    const expiredAtDate = this.parseDateOnly(dto.expiredAt, 'expiredAt');
    const expiredAtStr = this.formatDateOnly(expiredAtDate)!;
    const manufacturedAtDate = dto.manufacturedAt
      ? this.parseDateOnly(dto.manufacturedAt, 'manufacturedAt')
      : null;
    const manufacturedAtStr = this.formatDateOnly(manufacturedAtDate);

    if (manufacturedAtDate && manufacturedAtDate.getTime() > expiredAtDate.getTime()) {
      throw new BadRequestException('manufacturedAt must be on or before expiredAt');
    }

    const today = this.getUtcToday();
    if (expiredAtDate.getTime() < today.getTime()) {
      throw new BadRequestException('expiredAt must not be in the past');
    }

    let result: ImportInventoryResult;
    try {
      result = await this.prisma.$transaction(async (tx) => {
        const [branch, product] = await Promise.all([
          tx.branch.findUnique({
            where: { id: branchId },
            select: { id: true, isActive: true },
          }),
          tx.product.findUnique({
            where: { id: dto.productId },
            select: { id: true, isActive: true },
          }),
        ]);

        if (!branch) {
          throw new NotFoundException('Branch not found');
        }
        if (!branch.isActive) {
          throw new BadRequestException('Branch is inactive');
        }
        if (!product) {
          throw new NotFoundException('Product not found');
        }
        if (!product.isActive) {
          throw new BadRequestException('Product is inactive');
        }

        const lockedRows = await tx.$queryRaw<LockedBatchRow[]>(Prisma.sql`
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
          WHERE "branch_id" = ${branchId}::uuid
            AND "product_id" = ${dto.productId}::uuid
            AND "batch_number" = ${batchNumber}
          ORDER BY "id" ASC
          FOR UPDATE
        `);

        const note = dto.note?.trim() || null;

        if (lockedRows.length > 0) {
          const existing = lockedRows[0];
          const existingExpiredAt = this.formatDateOnly(existing.expired_at);
          if (existingExpiredAt !== expiredAtStr) {
            throw new ConflictException(
              `Batch "${batchNumber}" already exists with a different expiration date (${existingExpiredAt})`,
            );
          }

          const existingManufacturedAt = this.formatDateOnly(existing.manufactured_at);
          if (
            manufacturedAtStr !== null &&
            existingManufacturedAt !== null &&
            existingManufacturedAt !== manufacturedAtStr
          ) {
            throw new ConflictException(
              `Batch "${batchNumber}" already exists with a different manufacturing date (${existingManufacturedAt})`,
            );
          }

          const balanceBefore = existing.quantity_on_hand;
          const balanceAfter = balanceBefore + dto.quantity;

          const updatedBatch = await tx.productBatch.update({
            where: { id: existing.id },
            data: {
              quantityOnHand: balanceAfter,
              manufacturedAt: existing.manufactured_at ? undefined : manufacturedAtDate ?? undefined,
              version: { increment: 1 },
            },
            include: BATCH_INCLUDE,
          });

          const movement = await tx.stockMovement.create({
            data: {
              branchId,
              productId: dto.productId,
              batchId: existing.id,
              type: StockMovementType.IMPORT,
              quantityDelta: dto.quantity,
              balanceBefore,
              balanceAfter,
              referenceType: MOVEMENT_REFERENCE_TYPE_MANUAL,
              referenceId: null,
              note,
              createdBy: currentUser.id,
            },
            include: MOVEMENT_INCLUDE,
          });

          return {
            batch: this.mapBatch(updatedBatch),
            movement: this.mapMovement(movement),
            created: false,
          };
        }

        const createdBatch = await tx.productBatch.create({
          data: {
            branchId,
            productId: dto.productId,
            batchNumber,
            manufacturedAt: manufacturedAtDate,
            expiredAt: expiredAtDate,
            initialQuantity: dto.quantity,
            quantityOnHand: dto.quantity,
            quantityReserved: 0,
            version: 1,
          },
          include: BATCH_INCLUDE,
        });

        const movement = await tx.stockMovement.create({
          data: {
            branchId,
            productId: dto.productId,
            batchId: createdBatch.id,
            type: StockMovementType.IMPORT,
            quantityDelta: dto.quantity,
            balanceBefore: 0,
            balanceAfter: dto.quantity,
            referenceType: MOVEMENT_REFERENCE_TYPE_MANUAL,
            referenceId: null,
            note,
            createdBy: currentUser.id,
          },
          include: MOVEMENT_INCLUDE,
        });

        return {
          batch: this.mapBatch(createdBatch),
          movement: this.mapMovement(movement),
          created: true,
        };
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException(
          `Batch "${batchNumber}" was concurrently created, please retry`,
        );
      }
      throw error;
    }

    await this.invalidateBranchSummaryCache(branchId);
    this.realtimeService.emitInventoryUpdated({
      branchId,
      action: 'IMPORT',
      reason: result.created ? 'Stock batch imported' : 'Stock batch replenished',
      productIds: [result.batch.productId],
      batchIds: [result.batch.id],
      updatedBy: currentUser.id,
      updatedAt: new Date().toISOString(),
      referenceId: result.movement.id,
    });
    return result;
  }

  async exportStock(
    dto: ExportInventoryDto,
    currentUser: AuthUser,
  ): Promise<ExportInventoryResult> {
    const branchId = this.resolveRequiredBranchId(currentUser, dto.branchId);

    if (!dto.batchId && !dto.productId) {
      throw new BadRequestException('Either batchId or productId is required for export');
    }

    const note = dto.note?.trim() || null;

    const result = await this.prisma.$transaction(async (tx) => {
      if (dto.batchId) {
        const lockedRows = await tx.$queryRaw<LockedBatchRow[]>(Prisma.sql`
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
          WHERE "id" = ${dto.batchId}::uuid
          ORDER BY "id" ASC
          FOR UPDATE
        `);

        if (lockedRows.length === 0) {
          throw new NotFoundException('Batch not found');
        }

        const batch = lockedRows[0];
        if (batch.branch_id !== branchId) {
          throw new ForbiddenException('Batch does not belong to the specified branch');
        }
        if (dto.productId && batch.product_id !== dto.productId) {
          throw new BadRequestException('Batch does not match the specified product');
        }

        const available = batch.quantity_on_hand - batch.quantity_reserved;
        if (available < dto.quantity) {
          throw new ConflictException(
            `Insufficient available stock in batch "${batch.batch_number}" (available: ${available}, requested: ${dto.quantity})`,
          );
        }

        const balanceBefore = batch.quantity_on_hand;
        const balanceAfter = balanceBefore - dto.quantity;

        await tx.productBatch.update({
          where: { id: batch.id },
          data: {
            quantityOnHand: balanceAfter,
            version: { increment: 1 },
          },
        });

        const movement = await tx.stockMovement.create({
          data: {
            branchId,
            productId: batch.product_id,
            batchId: batch.id,
            type: StockMovementType.EXPORT,
            quantityDelta: -dto.quantity,
            balanceBefore,
            balanceAfter,
            referenceType: MOVEMENT_REFERENCE_TYPE_MANUAL,
            referenceId: null,
            note,
            createdBy: currentUser.id,
          },
          select: { id: true },
        });

        return {
          mode: 'BATCH' as const,
          branchId,
          productId: batch.product_id,
          totalExported: dto.quantity,
          allocations: [
            {
              batchId: batch.id,
              batchNumber: batch.batch_number,
              expiredAt: this.formatDateOnly(batch.expired_at)!,
              quantity: dto.quantity,
              balanceBefore,
              balanceAfter,
              movementId: movement.id,
            },
          ],
        };
      }

      const productId = dto.productId!;
      const [branch, product] = await Promise.all([
        tx.branch.findUnique({ where: { id: branchId }, select: { id: true } }),
        tx.product.findUnique({ where: { id: productId }, select: { id: true } }),
      ]);

      if (!branch) {
        throw new NotFoundException('Branch not found');
      }
      if (!product) {
        throw new NotFoundException('Product not found');
      }

      const candidates = await tx.$queryRaw<CandidateBatchIdRow[]>(Prisma.sql`
        SELECT "id"
        FROM "product_batches"
        WHERE "branch_id" = ${branchId}::uuid
          AND "product_id" = ${productId}::uuid
          AND "expired_at" >= CURRENT_DATE
          AND "quantity_on_hand" > "quantity_reserved"
        ORDER BY "expired_at" ASC, "id" ASC
      `);

      if (candidates.length === 0) {
        throw new ConflictException(
          `Insufficient available non-expired stock (available: 0, requested: ${dto.quantity})`,
        );
      }

      const candidateIds = candidates.map((row) => row.id);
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
        WHERE "id" = ANY(${candidateIds}::uuid[])
        ORDER BY "id" ASC
        FOR UPDATE
      `);

      const todayStr = this.formatDateOnly(this.getUtcToday())!;
      const eligibleBatches = lockedBatches
        .filter((row) => {
          const available = row.quantity_on_hand - row.quantity_reserved;
          const expiredAtStr = this.formatDateOnly(row.expired_at)!;
          return available > 0 && expiredAtStr >= todayStr;
        })
        .sort((a, b) => {
          const expA = this.formatDateOnly(a.expired_at)!;
          const expB = this.formatDateOnly(b.expired_at)!;
          if (expA !== expB) {
            return expA.localeCompare(expB);
          }
          return a.id.localeCompare(b.id);
        });

      const totalAvailable = eligibleBatches.reduce(
        (sum, row) => sum + (row.quantity_on_hand - row.quantity_reserved),
        0,
      );

      if (totalAvailable < dto.quantity) {
        throw new ConflictException(
          `Insufficient available non-expired stock (available: ${totalAvailable}, requested: ${dto.quantity})`,
        );
      }

      let remaining = dto.quantity;
      const allocations: ExportAllocationItem[] = [];

      for (const batch of eligibleBatches) {
        if (remaining === 0) {
          break;
        }

        const available = batch.quantity_on_hand - batch.quantity_reserved;
        const allocatedQty = Math.min(available, remaining);
        const balanceBefore = batch.quantity_on_hand;
        const balanceAfter = balanceBefore - allocatedQty;

        await tx.productBatch.update({
          where: { id: batch.id },
          data: {
            quantityOnHand: balanceAfter,
            version: { increment: 1 },
          },
        });

        const movement = await tx.stockMovement.create({
          data: {
            branchId,
            productId,
            batchId: batch.id,
            type: StockMovementType.EXPORT,
            quantityDelta: -allocatedQty,
            balanceBefore,
            balanceAfter,
            referenceType: MOVEMENT_REFERENCE_TYPE_MANUAL,
            referenceId: null,
            note,
            createdBy: currentUser.id,
          },
          select: { id: true },
        });

        allocations.push({
          batchId: batch.id,
          batchNumber: batch.batch_number,
          expiredAt: this.formatDateOnly(batch.expired_at)!,
          quantity: allocatedQty,
          balanceBefore,
          balanceAfter,
          movementId: movement.id,
        });

        remaining -= allocatedQty;
      }

      return {
        mode: 'FEFO' as const,
        branchId,
        productId,
        totalExported: dto.quantity,
        allocations,
      };
    });

    await this.invalidateBranchSummaryCache(branchId);
    this.realtimeService.emitInventoryUpdated({
      branchId: result.branchId,
      action: 'EXPORT',
      reason:
        result.mode === 'FEFO'
          ? 'Manual FEFO stock export'
          : 'Manual batch stock export',
      productIds: [result.productId],
      batchIds: Array.from(new Set(result.allocations.map((item) => item.batchId))),
      updatedBy: currentUser.id,
      updatedAt: new Date().toISOString(),
    });
    return result;
  }

  async adjustStock(
    dto: AdjustInventoryDto,
    currentUser: AuthUser,
  ): Promise<AdjustInventoryResult> {
    if (dto.quantityDelta === 0) {
      throw new BadRequestException('quantityDelta must not be 0');
    }

    const note = dto.note.trim();
    if (!note) {
      throw new BadRequestException('note is required for inventory adjustments');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<LockedBatchRow[]>(Prisma.sql`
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
        WHERE "id" = ${dto.batchId}::uuid
        ORDER BY "id" ASC
        FOR UPDATE
      `);

      if (lockedRows.length === 0) {
        throw new NotFoundException('Batch not found');
      }

      const batch = lockedRows[0];
      this.assertBatchAccess(currentUser, batch.branch_id);

      if (dto.branchId && dto.branchId !== batch.branch_id) {
        throw new ForbiddenException('Batch does not belong to the specified branch');
      }

      const balanceBefore = batch.quantity_on_hand;
      const balanceAfter = balanceBefore + dto.quantityDelta;

      if (balanceAfter < 0) {
        throw new ConflictException(
          `Adjustment would result in negative stock (current: ${balanceBefore}, delta: ${dto.quantityDelta})`,
        );
      }

      if (balanceAfter < batch.quantity_reserved) {
        throw new ConflictException(
          `Adjustment would reduce stock below reserved quantity (reserved: ${batch.quantity_reserved}, resulting: ${balanceAfter})`,
        );
      }

      const updatedBatch = await tx.productBatch.update({
        where: { id: batch.id },
        data: {
          quantityOnHand: balanceAfter,
          version: { increment: 1 },
        },
        include: BATCH_INCLUDE,
      });

      const movement = await tx.stockMovement.create({
        data: {
          branchId: batch.branch_id,
          productId: batch.product_id,
          batchId: batch.id,
          type: StockMovementType.ADJUSTMENT,
          quantityDelta: dto.quantityDelta,
          balanceBefore,
          balanceAfter,
          referenceType: MOVEMENT_REFERENCE_TYPE_MANUAL,
          referenceId: null,
          note,
          createdBy: currentUser.id,
        },
        include: MOVEMENT_INCLUDE,
      });

      return {
        batch: this.mapBatch(updatedBatch),
        movement: this.mapMovement(movement),
      };
    });

    await this.invalidateBranchSummaryCache(result.batch.branchId);
    this.realtimeService.emitInventoryUpdated({
      branchId: result.batch.branchId,
      action: 'ADJUST',
      reason: note,
      productIds: [result.batch.productId],
      batchIds: [result.batch.id],
      updatedBy: currentUser.id,
      updatedAt: new Date().toISOString(),
      referenceId: result.movement.id,
    });
    return result;
  }

  async findMovements(
    query: QueryMovementsDto,
    currentUser: AuthUser,
  ): Promise<PaginatedResponse<StockMovementItem>> {
    const effectiveBranchId = this.resolveScopedBranchId(currentUser, query.branchId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.StockMovementWhereInput = {};

    if (effectiveBranchId) {
      where.branchId = effectiveBranchId;
    }
    if (query.productId) {
      where.productId = query.productId;
    }
    if (query.batchId) {
      where.batchId = query.batchId;
    }
    if (query.type) {
      where.type = query.type;
    }

    if (query.fromDate || query.toDate) {
      const from = query.fromDate
        ? this.parseFilterDate(query.fromDate, 'start', 'fromDate')
        : undefined;
      const to = query.toDate
        ? this.parseFilterDate(query.toDate, 'end', 'toDate')
        : undefined;

      if (from && to && from.getTime() > to.getTime()) {
        throw new BadRequestException('fromDate must be before or equal to toDate');
      }

      where.createdAt = {
        ...(from ? { gte: from } : {}),
        ...(to ? { lte: to } : {}),
      };
    }

    const [rows, total] = await Promise.all([
      this.prisma.stockMovement.findMany({
        where,
        include: MOVEMENT_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.stockMovement.count({ where }),
    ]);

    return {
      data: rows.map((row) => this.mapMovement(row)),
      total,
      page,
      limit,
    };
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

  private assertBatchAccess(currentUser: AuthUser, batchBranchId: string): void {
    if (currentUser.role === UserRole.ADMIN) {
      return;
    }

    if (!currentUser.branchId) {
      throw new ForbiddenException('Non-admin account is missing branch assignment');
    }

    if (batchBranchId !== currentUser.branchId) {
      throw new ForbiddenException('Access to this branch is forbidden');
    }
  }

  private async buildSummaryCacheKey(
    branchId: string | null,
    params: Record<string, string | number | boolean | null>,
  ): Promise<string | null> {
    const scope = branchId ?? INVENTORY_CACHE_ALL_SCOPE;
    const versionKey = `${INVENTORY_SUMMARY_VERSION_PREFIX}${scope}`;
    const digest = createHash('sha256').update(JSON.stringify(params)).digest('hex').slice(0, 16);

    try {
      const redis = this.redisService.getClient();
      const version = (await redis.get(versionKey)) ?? '0';
      return `${INVENTORY_SUMMARY_CACHE_PREFIX}${scope}:v${version}:${digest}`;
    } catch (error) {
      this.logger.warn(`Redis version lookup failed for ${versionKey}: ${this.formatError(error)}`);
      return null;
    }
  }

  private async readSummaryCache(
    cacheKey: string | null,
  ): Promise<PaginatedResponse<InventorySummaryItem> | null> {
    if (!cacheKey) {
      return null;
    }

    try {
      const redis = this.redisService.getClient();
      const raw = await redis.get(cacheKey);
      if (!raw) {
        return null;
      }
      return JSON.parse(raw) as PaginatedResponse<InventorySummaryItem>;
    } catch (error) {
      this.logger.warn(`Redis cache read failed for ${cacheKey}: ${this.formatError(error)}`);
      return null;
    }
  }

  private async writeSummaryCache(
    cacheKey: string | null,
    payload: PaginatedResponse<InventorySummaryItem>,
  ): Promise<void> {
    if (!cacheKey) {
      return;
    }

    try {
      const redis = this.redisService.getClient();
      await redis.set(cacheKey, JSON.stringify(payload), 'EX', this.cacheTtlSeconds);
    } catch (error) {
      this.logger.warn(`Redis cache write failed for ${cacheKey}: ${this.formatError(error)}`);
    }
  }

  async invalidateBranchSummaryCache(branchId: string): Promise<void> {
    const branchVersionKey = `${INVENTORY_SUMMARY_VERSION_PREFIX}${branchId}`;
    const allVersionKey = `${INVENTORY_SUMMARY_VERSION_PREFIX}${INVENTORY_CACHE_ALL_SCOPE}`;

    try {
      const redis = this.redisService.getClient();
      const pipeline = redis.pipeline();
      pipeline.incr(branchVersionKey);
      pipeline.expire(branchVersionKey, DEFAULT_INVENTORY_VERSION_TTL_SECONDS);
      pipeline.incr(allVersionKey);
      pipeline.expire(allVersionKey, DEFAULT_INVENTORY_VERSION_TTL_SECONDS);
      await pipeline.exec();
    } catch (error) {
      this.logger.warn(
        `Redis cache invalidation failed for branch ${branchId}: ${this.formatError(error)}`,
      );
    }
  }

  private mapBatch(batch: BatchRecord): BatchItem {
    return {
      id: batch.id,
      branchId: batch.branchId,
      productId: batch.productId,
      batchNumber: batch.batchNumber,
      importedAt: batch.importedAt.toISOString(),
      manufacturedAt: this.formatDateOnly(batch.manufacturedAt),
      expiredAt: this.formatDateOnly(batch.expiredAt)!,
      initialQuantity: batch.initialQuantity,
      quantityOnHand: batch.quantityOnHand,
      quantityReserved: batch.quantityReserved,
      quantityAvailable: batch.quantityOnHand - batch.quantityReserved,
      version: batch.version,
      createdAt: batch.createdAt.toISOString(),
      updatedAt: batch.updatedAt.toISOString(),
      branch: batch.branch,
      product: batch.product,
    };
  }

  private mapMovement(movement: MovementRecord): StockMovementItem {
    return {
      id: movement.id,
      branchId: movement.branchId,
      productId: movement.productId,
      batchId: movement.batchId,
      type: movement.type,
      quantityDelta: movement.quantityDelta,
      balanceBefore: movement.balanceBefore,
      balanceAfter: movement.balanceAfter,
      referenceType: movement.referenceType,
      referenceId: movement.referenceId,
      note: movement.note,
      createdBy: movement.createdBy,
      createdAt: movement.createdAt.toISOString(),
      branch: movement.branch,
      product: movement.product,
      batch: {
        id: movement.batch.id,
        batchNumber: movement.batch.batchNumber,
        expiredAt: this.formatDateOnly(movement.batch.expiredAt)!,
      },
      creator: movement.creator,
    };
  }

  private parseDateOnly(value: string, fieldName: string): Date {
    const trimmed = value.trim();
    const datePart = DATE_ONLY_REGEX.test(trimmed) ? trimmed : trimmed.slice(0, 10);

    if (!DATE_ONLY_REGEX.test(datePart)) {
      throw new BadRequestException(`${fieldName} must be a valid date (YYYY-MM-DD)`);
    }

    const parsed = new Date(`${datePart}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== datePart) {
      throw new BadRequestException(`${fieldName} must be a valid calendar date`);
    }

    return parsed;
  }

  private parseFilterDate(value: string, boundary: 'start' | 'end', fieldName: string): Date {
    const trimmed = value.trim();
    if (DATE_ONLY_REGEX.test(trimmed)) {
      const dateOnly = this.parseDateOnly(trimmed, fieldName);
      if (boundary === 'end') {
        dateOnly.setUTCHours(23, 59, 59, 999);
      }
      return dateOnly;
    }

    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`${fieldName} must be a valid date`);
    }
    return parsed;
  }

  private formatDateOnly(value: Date | string | null): string | null {
    if (!value) {
      return null;
    }
    if (typeof value === 'string') {
      return value.slice(0, 10);
    }
    return value.toISOString().slice(0, 10);
  }

  private getUtcToday(): Date {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }

  private formatError(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
