import { DeliveryStatus, ReportFormat, ReportStatus, ReportType } from '@prisma/client';
import {
  REALTIME_BRANCH_ALL_ROOM,
  REALTIME_EVENTS,
  resolveCorsOrigin,
} from './realtime.constants';
import { RealtimeService } from './realtime.service';

describe('RealtimeService & constants', () => {
  describe('resolveCorsOrigin', () => {
    it('returns false when CORS_ORIGIN is empty or missing', () => {
      expect(resolveCorsOrigin(undefined)).toBe(false);
      expect(resolveCorsOrigin('')).toBe(false);
      expect(resolveCorsOrigin('   ,  ')).toBe(false);
    });

    it('parses single and comma-separated origins cleanly', () => {
      expect(resolveCorsOrigin('http://localhost:5173')).toEqual(['http://localhost:5173']);
      expect(resolveCorsOrigin(' http://localhost:5173 , https://app.example.com , ')).toEqual([
        'http://localhost:5173',
        'https://app.example.com',
      ]);
    });
  });

  it('safely skips emit when server is not initialized', () => {
    const service = new RealtimeService();
    expect(service.emitToBranch('branch-a', 'test.event', { ok: true })).toBe(false);
    expect(service.emitToUser('user-a', 'test.event', { ok: true })).toBe(false);
  });

  it('catches emit errors without throwing', () => {
    const service = new RealtimeService();
    const emit = jest.fn(() => {
      throw new Error('socket failure');
    });
    service.setServer({ to: jest.fn(() => ({ emit })) } as unknown as Parameters<
      RealtimeService['setServer']
    >[0]);

    expect(() => service.emitToBranch('branch-a', 'test.event', {})).not.toThrow();
    expect(service.emitToBranch('branch-a', 'test.event', {})).toBe(false);
    expect(() => service.emitToUser('user-a', 'test.event', {})).not.toThrow();
    expect(service.emitToUser('user-a', 'test.event', {})).toBe(false);
  });

  it('emits branch and user events to the expected Socket.IO rooms', () => {
    const service = new RealtimeService();
    const emit = jest.fn();
    const to = jest.fn(() => ({ emit }));
    service.setServer({ to } as unknown as Parameters<RealtimeService['setServer']>[0]);

    const createdPayload = {
      orderId: 'order-1',
      orderCode: 'DO-20261219-0001',
      branchId: 'branch-a',
      status: DeliveryStatus.PENDING,
      createdBy: 'user-1',
      createdAt: '2026-12-19T10:00:00.000Z',
    };
    expect(service.emitDeliveryCreated(createdPayload)).toBe(true);
    expect(to).toHaveBeenCalledWith(['branch:branch-a', REALTIME_BRANCH_ALL_ROOM]);
    expect(emit).toHaveBeenCalledWith(REALTIME_EVENTS.DELIVERY_CREATED, createdPayload);

    const statusPayload = {
      orderId: 'order-1',
      orderCode: 'DO-20261219-0001',
      branchId: 'branch-a',
      fromStatus: DeliveryStatus.PENDING,
      toStatus: DeliveryStatus.PICKING,
      changedBy: 'user-1',
      updatedAt: '2026-12-19T10:05:00.000Z',
      note: 'Started picking',
      failedReason: null,
    };
    expect(service.emitDeliveryStatusUpdated(statusPayload)).toBe(true);
    expect(to).toHaveBeenCalledWith(['branch:branch-a', REALTIME_BRANCH_ALL_ROOM]);
    expect(emit).toHaveBeenCalledWith(REALTIME_EVENTS.DELIVERY_STATUS_UPDATED, statusPayload);

    const inventoryPayload = {
      branchId: 'branch-b',
      action: 'IMPORT' as const,
      reason: 'Stock batch imported',
      productIds: ['prod-1'],
      batchIds: ['batch-1'],
      updatedBy: 'user-2',
      updatedAt: '2026-12-19T10:10:00.000Z',
      referenceId: 'mov-1',
    };
    expect(service.emitInventoryUpdated(inventoryPayload)).toBe(true);
    expect(to).toHaveBeenCalledWith(['branch:branch-b', REALTIME_BRANCH_ALL_ROOM]);
    expect(emit).toHaveBeenCalledWith(REALTIME_EVENTS.INVENTORY_UPDATED, inventoryPayload);

    const reportPayload = {
      jobId: 'job-1',
      type: ReportType.INVENTORY_SUMMARY,
      format: ReportFormat.XLSX,
      status: ReportStatus.COMPLETED,
      fileName: 'inventory.xlsx',
      totalRows: 100,
      updatedAt: '2026-12-19T10:15:00.000Z',
    };
    expect(service.emitReportStatusUpdated('user-9', reportPayload)).toBe(true);
    expect(to).toHaveBeenCalledWith('user:user-9');
    expect(emit).toHaveBeenCalledWith(REALTIME_EVENTS.REPORT_STATUS_UPDATED, reportPayload);
  });
});
