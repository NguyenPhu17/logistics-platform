import { Injectable } from '@nestjs/common';
import { Prisma, ReportType, StockMovementType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { DEFAULT_EXPIRING_WITHIN_DAYS } from '../reports.constants';
import { ReportFilters } from '../reports.types';
import { ReportDefinition, ReportRow } from './report-dataset.types';

interface InventorySummaryRow {
  branch_id: string;
  branch_code: string;
  branch_name: string;
  product_id: string;
  sku: string;
  product_name: string;
  unit: string;
  min_stock_threshold: number;
  total_on_hand: bigint | number | string;
  total_reserved: bigint | number | string;
  total_available: bigint | number | string;
  nearest_expired_at: Date | string | null;
  active_batch_count: bigint | number | string;
}

@Injectable()
export class ReportDataProvider {
  constructor(private readonly prisma: PrismaService) {}

  getDefinition(type: ReportType, filters: ReportFilters): ReportDefinition {
    const subtitle = this.buildFilterSubtitle(filters);

    switch (type) {
      case ReportType.INVENTORY_SUMMARY:
        return {
          title: 'Báo cáo Tổng hợp Tồn kho',
          subtitle,
          sheetName: 'Inventory Summary',
          columns: [
            { key: 'branchCode', header: 'Mã CN', width: 14, pdfWeight: 1.0 },
            { key: 'branchName', header: 'Chi nhánh', width: 24, pdfWeight: 1.5 },
            { key: 'sku', header: 'SKU', width: 16, pdfWeight: 1.1 },
            { key: 'productName', header: 'Sản phẩm', width: 28, pdfWeight: 1.9 },
            { key: 'unit', header: 'ĐVT', width: 10, pdfWeight: 0.7, align: 'center' },
            { key: 'minStockThreshold', header: 'Ngưỡng tối thiểu', width: 16, pdfWeight: 1.0, align: 'right' },
            { key: 'totalOnHand', header: 'Tồn thực tế', width: 14, pdfWeight: 0.9, align: 'right' },
            { key: 'totalReserved', header: 'Đang giữ', width: 12, pdfWeight: 0.85, align: 'right' },
            { key: 'totalAvailable', header: 'Khả dụng', width: 12, pdfWeight: 0.9, align: 'right' },
            { key: 'activeBatchCount', header: 'Số lô', width: 10, pdfWeight: 0.65, align: 'right' },
            { key: 'nearestExpiredAt', header: 'HSD gần nhất', width: 15, pdfWeight: 1.05, align: 'center' },
            { key: 'lowStock', header: 'Cảnh báo', width: 14, pdfWeight: 0.9, align: 'center' },
          ],
        };

      case ReportType.STOCK_MOVEMENTS:
        return {
          title: 'Báo cáo Sổ cái Biến động Tồn kho',
          subtitle,
          sheetName: 'Stock Movements',
          columns: [
            { key: 'createdAt', header: 'Thời gian', width: 20, pdfWeight: 1.3 },
            { key: 'branchCode', header: 'Mã CN', width: 13, pdfWeight: 0.9 },
            { key: 'sku', header: 'SKU', width: 15, pdfWeight: 1.0 },
            { key: 'productName', header: 'Sản phẩm', width: 24, pdfWeight: 1.6 },
            { key: 'batchNumber', header: 'Số lô', width: 18, pdfWeight: 1.15 },
            { key: 'type', header: 'Loại', width: 14, pdfWeight: 0.95, align: 'center' },
            { key: 'quantityDelta', header: 'Biến động', width: 12, pdfWeight: 0.8, align: 'right' },
            { key: 'balanceBefore', header: 'Trước', width: 10, pdfWeight: 0.7, align: 'right' },
            { key: 'balanceAfter', header: 'Sau', width: 10, pdfWeight: 0.7, align: 'right' },
            { key: 'reference', header: 'Tham chiếu', width: 18, pdfWeight: 1.0 },
            { key: 'createdBy', header: 'Người thực hiện', width: 20, pdfWeight: 1.2 },
            { key: 'note', header: 'Ghi chú', width: 26, pdfWeight: 1.4 },
          ],
        };

      case ReportType.DELIVERY_ORDERS:
        return {
          title: 'Báo cáo Đơn Giao hàng',
          subtitle,
          sheetName: 'Delivery Orders',
          columns: [
            { key: 'orderCode', header: 'Mã đơn', width: 19, pdfWeight: 1.25 },
            { key: 'branchCode', header: 'Mã CN', width: 13, pdfWeight: 0.9 },
            { key: 'status', header: 'Trạng thái', width: 14, pdfWeight: 0.95, align: 'center' },
            { key: 'recipientName', header: 'Người nhận', width: 20, pdfWeight: 1.3 },
            { key: 'recipientPhone', header: 'SĐT', width: 15, pdfWeight: 1.0 },
            { key: 'deliveryAddress', header: 'Địa chỉ giao', width: 30, pdfWeight: 1.8 },
            { key: 'itemCount', header: 'Số dòng', width: 10, pdfWeight: 0.65, align: 'right' },
            { key: 'totalQuantity', header: 'Tổng SL', width: 11, pdfWeight: 0.7, align: 'right' },
            { key: 'assignee', header: 'Phụ trách', width: 20, pdfWeight: 1.2 },
            { key: 'creator', header: 'Người tạo', width: 20, pdfWeight: 1.1 },
            { key: 'failedReason', header: 'Lý do lỗi', width: 22, pdfWeight: 1.15 },
            { key: 'createdAt', header: 'Ngày tạo', width: 20, pdfWeight: 1.2 },
          ],
        };

      case ReportType.EXPIRING_BATCHES:
        return {
          title: 'Báo cáo Lô hàng Sắp hết hạn',
          subtitle,
          sheetName: 'Expiring Batches',
          columns: [
            { key: 'branchCode', header: 'Mã CN', width: 13, pdfWeight: 0.9 },
            { key: 'branchName', header: 'Chi nhánh', width: 22, pdfWeight: 1.3 },
            { key: 'sku', header: 'SKU', width: 15, pdfWeight: 1.0 },
            { key: 'productName', header: 'Sản phẩm', width: 26, pdfWeight: 1.7 },
            { key: 'batchNumber', header: 'Số lô', width: 18, pdfWeight: 1.2 },
            { key: 'importedAt', header: 'Ngày nhập', width: 14, pdfWeight: 0.95, align: 'center' },
            { key: 'expiredAt', header: 'Hạn sử dụng', width: 14, pdfWeight: 1.0, align: 'center' },
            { key: 'daysUntilExpiry', header: 'Còn lại (ngày)', width: 15, pdfWeight: 0.9, align: 'right' },
            { key: 'quantityOnHand', header: 'Tồn thực tế', width: 13, pdfWeight: 0.85, align: 'right' },
            { key: 'quantityReserved', header: 'Đang giữ', width: 12, pdfWeight: 0.8, align: 'right' },
            { key: 'quantityAvailable', header: 'Khả dụng', width: 12, pdfWeight: 0.8, align: 'right' },
            { key: 'expiryStatus', header: 'Tình trạng', width: 15, pdfWeight: 1.0, align: 'center' },
          ],
        };
    }
  }

  async *iterateBatches(
    type: ReportType,
    filters: ReportFilters,
    batchSize: number,
  ): AsyncGenerator<ReportRow[], void, unknown> {
    const safeBatchSize = Math.max(1, Math.min(batchSize, 5000));

    switch (type) {
      case ReportType.INVENTORY_SUMMARY:
        yield* this.iterateInventorySummary(filters, safeBatchSize);
        return;
      case ReportType.STOCK_MOVEMENTS:
        yield* this.iterateStockMovements(filters, safeBatchSize);
        return;
      case ReportType.DELIVERY_ORDERS:
        yield* this.iterateDeliveryOrders(filters, safeBatchSize);
        return;
      case ReportType.EXPIRING_BATCHES:
        yield* this.iterateExpiringBatches(filters, safeBatchSize);
        return;
    }
  }

  private async *iterateInventorySummary(
    filters: ReportFilters,
    batchSize: number,
  ): AsyncGenerator<ReportRow[], void, unknown> {
    const baseConditions: Prisma.Sql[] = [Prisma.sql`1 = 1`];

    if (filters.branchId) {
      baseConditions.push(Prisma.sql`v.branch_id = ${filters.branchId}::uuid`);
    }
    if (filters.productId) {
      baseConditions.push(Prisma.sql`v.product_id = ${filters.productId}::uuid`);
    }
    if (filters.inStockOnly) {
      baseConditions.push(Prisma.sql`v.total_on_hand > 0`);
    }
    if (filters.lowStockOnly) {
      baseConditions.push(Prisma.sql`v.total_available <= p.min_stock_threshold`);
    }
    if (filters.search) {
      const pattern = `%${filters.search}%`;
      baseConditions.push(
        Prisma.sql`(p.sku ILIKE ${pattern} OR p.name ILIKE ${pattern})`,
      );
    }

    let lastBranchId: string | null = null;
    let lastProductId: string | null = null;

    while (true) {
      const conditions = [...baseConditions];
      if (lastBranchId && lastProductId) {
        conditions.push(
          Prisma.sql`(v.branch_id, v.product_id) > (${lastBranchId}::uuid, ${lastProductId}::uuid)`,
        );
      }

      const whereClause = Prisma.join(conditions, ' AND ');
      const rows = await this.prisma.$queryRaw<InventorySummaryRow[]>(
        Prisma.sql`
          SELECT
            v.branch_id,
            br.code AS branch_code,
            br.name AS branch_name,
            v.product_id,
            p.sku,
            p.name AS product_name,
            p.unit,
            p.min_stock_threshold,
            v.total_on_hand,
            v.total_reserved,
            v.total_available,
            v.nearest_expired_at,
            v.active_batch_count
          FROM v_branch_product_inventory v
          INNER JOIN branches br ON br.id = v.branch_id
          INNER JOIN products p ON p.id = v.product_id
          WHERE ${whereClause}
          ORDER BY v.branch_id ASC, v.product_id ASC
          LIMIT ${batchSize}
        `,
      );

      if (rows.length === 0) {
        break;
      }

      const mapped: ReportRow[] = rows.map((row) => {
        const totalOnHand = Number(row.total_on_hand);
        const totalReserved = Number(row.total_reserved);
        const totalAvailable = Number(row.total_available);
        const minThreshold = Number(row.min_stock_threshold);

        return {
          branchCode: row.branch_code,
          branchName: row.branch_name,
          sku: row.sku,
          productName: row.product_name,
          unit: row.unit,
          minStockThreshold: minThreshold,
          totalOnHand,
          totalReserved,
          totalAvailable,
          activeBatchCount: Number(row.active_batch_count),
          nearestExpiredAt: row.nearest_expired_at
            ? this.formatDate(row.nearest_expired_at)
            : '',
          lowStock: totalAvailable <= minThreshold ? 'Tồn thấp' : 'Bình thường',
        };
      });

      yield mapped;

      if (rows.length < batchSize) {
        break;
      }

      const last = rows[rows.length - 1];
      lastBranchId = last.branch_id;
      lastProductId = last.product_id;
    }
  }

  private async *iterateStockMovements(
    filters: ReportFilters,
    batchSize: number,
  ): AsyncGenerator<ReportRow[], void, unknown> {
    const baseWhere: Prisma.StockMovementWhereInput = {};

    if (filters.branchId) {
      baseWhere.branchId = filters.branchId;
    }
    if (filters.productId) {
      baseWhere.productId = filters.productId;
    }
    if (filters.batchId) {
      baseWhere.batchId = filters.batchId;
    }
    const movementType: StockMovementType | undefined =
      filters.movementType ?? filters.type;
    if (movementType) {
      baseWhere.type = movementType;
    }

    const createdAtFilter = this.buildDateTimeRange(
      filters.fromDate,
      filters.toDate,
    );
    if (createdAtFilter) {
      baseWhere.createdAt = createdAtFilter;
    }

    let lastCreatedAt: Date | null = null;
    let lastId: string | null = null;

    while (true) {
      const where: Prisma.StockMovementWhereInput =
        lastCreatedAt && lastId
          ? {
              AND: [
                baseWhere,
                {
                  OR: [
                    { createdAt: { lt: lastCreatedAt } },
                    { createdAt: lastCreatedAt, id: { lt: lastId } },
                  ],
                },
              ],
            }
          : baseWhere;

      const rows = await this.prisma.stockMovement.findMany({
        where,
        include: {
          branch: { select: { code: true } },
          product: { select: { sku: true, name: true } },
          batch: { select: { batchNumber: true } },
          creator: { select: { fullName: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: batchSize,
      });

      if (rows.length === 0) {
        break;
      }

      const mapped: ReportRow[] = rows.map((row) => ({
        createdAt: this.formatDateTime(row.createdAt),
        branchCode: row.branch.code,
        sku: row.product.sku,
        productName: row.product.name,
        batchNumber: row.batch.batchNumber,
        type: row.type,
        quantityDelta: row.quantityDelta,
        balanceBefore: row.balanceBefore,
        balanceAfter: row.balanceAfter,
        reference: row.referenceType
          ? row.referenceId
            ? `${row.referenceType}:${row.referenceId.slice(0, 8)}`
            : row.referenceType
          : '',
        createdBy: row.creator.fullName,
        note: row.note ?? '',
      }));

      yield mapped;

      if (rows.length < batchSize) {
        break;
      }

      const last = rows[rows.length - 1];
      lastCreatedAt = last.createdAt;
      lastId = last.id;
    }
  }

  private async *iterateDeliveryOrders(
    filters: ReportFilters,
    batchSize: number,
  ): AsyncGenerator<ReportRow[], void, unknown> {
    const baseWhere: Prisma.DeliveryOrderWhereInput = {};

    if (filters.branchId) {
      baseWhere.branchId = filters.branchId;
    }
    if (filters.status) {
      baseWhere.status = filters.status;
    }
    if (filters.assignedTo) {
      baseWhere.assignedTo = filters.assignedTo;
    }
    if (filters.search) {
      baseWhere.OR = [
        { orderCode: { contains: filters.search, mode: 'insensitive' } },
        { recipientName: { contains: filters.search, mode: 'insensitive' } },
        { recipientPhone: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    const createdAtFilter = this.buildDateTimeRange(
      filters.fromDate,
      filters.toDate,
    );
    if (createdAtFilter) {
      baseWhere.createdAt = createdAtFilter;
    }

    let lastCreatedAt: Date | null = null;
    let lastId: string | null = null;

    while (true) {
      const where: Prisma.DeliveryOrderWhereInput =
        lastCreatedAt && lastId
          ? {
              AND: [
                baseWhere,
                {
                  OR: [
                    { createdAt: { lt: lastCreatedAt } },
                    { createdAt: lastCreatedAt, id: { lt: lastId } },
                  ],
                },
              ],
            }
          : baseWhere;

      const rows = await this.prisma.deliveryOrder.findMany({
        where,
        include: {
          branch: { select: { code: true } },
          assignee: { select: { fullName: true } },
          creator: { select: { fullName: true } },
          items: { select: { quantity: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: batchSize,
      });

      if (rows.length === 0) {
        break;
      }

      const mapped: ReportRow[] = rows.map((row) => {
        const totalQuantity = row.items.reduce(
          (sum, item) => sum + item.quantity,
          0,
        );
        return {
          orderCode: row.orderCode,
          branchCode: row.branch.code,
          status: row.status,
          recipientName: row.recipientName,
          recipientPhone: row.recipientPhone,
          deliveryAddress: row.deliveryAddress,
          itemCount: row.items.length,
          totalQuantity,
          assignee: row.assignee?.fullName ?? '',
          creator: row.creator.fullName,
          failedReason: row.failedReason ?? '',
          createdAt: this.formatDateTime(row.createdAt),
        };
      });

      yield mapped;

      if (rows.length < batchSize) {
        break;
      }

      const last = rows[rows.length - 1];
      lastCreatedAt = last.createdAt;
      lastId = last.id;
    }
  }

  private async *iterateExpiringBatches(
    filters: ReportFilters,
    batchSize: number,
  ): AsyncGenerator<ReportRow[], void, unknown> {
    const baseWhere: Prisma.ProductBatchWhereInput = {};

    if (filters.branchId) {
      baseWhere.branchId = filters.branchId;
    }
    if (filters.productId) {
      baseWhere.productId = filters.productId;
    }
    if (filters.inStockOnly !== false) {
      baseWhere.quantityOnHand = { gt: 0 };
    }

    const expiredAtFilter: Prisma.DateTimeFilter = {};
    if (filters.fromDate) {
      expiredAtFilter.gte = new Date(filters.fromDate);
    }
    if (filters.toDate) {
      expiredAtFilter.lte = new Date(filters.toDate);
    } else if (filters.expiringWithinDays !== undefined) {
      expiredAtFilter.lte = this.addUtcDays(
        this.startOfUtcDay(new Date()),
        filters.expiringWithinDays,
      );
    } else if (!filters.fromDate) {
      expiredAtFilter.lte = this.addUtcDays(
        this.startOfUtcDay(new Date()),
        DEFAULT_EXPIRING_WITHIN_DAYS,
      );
    }

    if (Object.keys(expiredAtFilter).length > 0) {
      baseWhere.expiredAt = expiredAtFilter;
    }

    const todayUtc = this.startOfUtcDay(new Date());
    let lastExpiredAt: Date | null = null;
    let lastId: string | null = null;

    while (true) {
      const where: Prisma.ProductBatchWhereInput =
        lastExpiredAt && lastId
          ? {
              AND: [
                baseWhere,
                {
                  OR: [
                    { expiredAt: { gt: lastExpiredAt } },
                    { expiredAt: lastExpiredAt, id: { gt: lastId } },
                  ],
                },
              ],
            }
          : baseWhere;

      const rows = await this.prisma.productBatch.findMany({
        where,
        include: {
          branch: { select: { code: true, name: true } },
          product: { select: { sku: true, name: true } },
        },
        orderBy: [{ expiredAt: 'asc' }, { id: 'asc' }],
        take: batchSize,
      });

      if (rows.length === 0) {
        break;
      }

      const mapped: ReportRow[] = rows.map((row) => {
        const expDay = this.startOfUtcDay(row.expiredAt);
        const daysUntilExpiry = Math.round(
          (expDay.getTime() - todayUtc.getTime()) / (24 * 60 * 60 * 1000),
        );
        const expiryStatus =
          daysUntilExpiry < 0
            ? 'Đã hết hạn'
            : daysUntilExpiry <= 7
              ? 'Khẩn cấp'
              : 'Sắp hết hạn';

        return {
          branchCode: row.branch.code,
          branchName: row.branch.name,
          sku: row.product.sku,
          productName: row.product.name,
          batchNumber: row.batchNumber,
          importedAt: this.formatDate(row.importedAt),
          expiredAt: this.formatDate(row.expiredAt),
          daysUntilExpiry,
          quantityOnHand: row.quantityOnHand,
          quantityReserved: row.quantityReserved,
          quantityAvailable: row.quantityOnHand - row.quantityReserved,
          expiryStatus,
        };
      });

      yield mapped;

      if (rows.length < batchSize) {
        break;
      }

      const last = rows[rows.length - 1];
      lastExpiredAt = last.expiredAt;
      lastId = last.id;
    }
  }

  private buildDateTimeRange(
    fromDate?: string,
    toDate?: string,
  ): Prisma.DateTimeFilter | undefined {
    const filter: Prisma.DateTimeFilter = {};
    if (fromDate) {
      filter.gte = new Date(fromDate);
    }
    if (toDate) {
      const end = new Date(toDate);
      if (/^\d{4}-\d{2}-\d{2}$/.test(toDate.trim())) {
        end.setUTCHours(23, 59, 59, 999);
      }
      filter.lte = end;
    }
    return Object.keys(filter).length > 0 ? filter : undefined;
  }

  private startOfUtcDay(date: Date): Date {
    return new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
    );
  }

  private addUtcDays(date: Date, days: number): Date {
    const copy = new Date(date.getTime());
    copy.setUTCDate(copy.getUTCDate() + days);
    return copy;
  }

  private formatDate(value: Date | string): string {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      return String(value);
    }
    return date.toISOString().slice(0, 10);
  }

  private formatDateTime(value: Date | string): string {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      return String(value);
    }
    return date.toISOString().replace('T', ' ').slice(0, 19);
  }

  private buildFilterSubtitle(filters: ReportFilters): string {
    const parts: string[] = [];
    if (filters.branchId) {
      parts.push(`Chi nhánh: ${filters.branchId.slice(0, 8)}`);
    }
    if (filters.fromDate || filters.toDate) {
      parts.push(
        `Thời gian: ${filters.fromDate ?? '...'} → ${filters.toDate ?? '...'}`,
      );
    }
    if (filters.expiringWithinDays !== undefined) {
      parts.push(`Trong ${filters.expiringWithinDays} ngày tới`);
    }
    if (filters.status) {
      parts.push(`Trạng thái: ${filters.status}`);
    }
    if (filters.movementType ?? filters.type) {
      parts.push(`Loại: ${filters.movementType ?? filters.type}`);
    }
    if (filters.lowStockOnly) {
      parts.push('Chỉ hàng tồn thấp');
    }
    if (filters.search) {
      parts.push(`Tìm kiếm: ${filters.search}`);
    }

    const generatedAt = this.formatDateTime(new Date());
    return parts.length > 0
      ? `Xuất lúc: ${generatedAt} UTC | ${parts.join(' | ')}`
      : `Xuất lúc: ${generatedAt} UTC | Toàn bộ dữ liệu`;
  }
}
