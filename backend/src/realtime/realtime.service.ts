import { Injectable, Logger } from '@nestjs/common';
import type { Namespace, Server } from 'socket.io';
import {
  getBranchRoom,
  getUserRoom,
  REALTIME_BRANCH_ALL_ROOM,
  REALTIME_EVENTS,
} from './realtime.constants';
import {
  DeliveryCreatedEvent,
  DeliveryStatusUpdatedEvent,
  InventoryUpdatedEvent,
  ReportStatusUpdatedEvent,
} from './realtime.types';

type RealtimeEmitter = Pick<Server | Namespace, 'to'>;

@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);
  private server: RealtimeEmitter | null = null;

  setServer(server: RealtimeEmitter): void {
    this.server = server;
  }

  emitToBranch<T>(branchId: string, event: string, payload: T): boolean {
    if (!this.server) {
      this.logger.warn(`Socket.IO server not initialized; skipped event "${event}"`);
      return false;
    }

    try {
      this.server.to([getBranchRoom(branchId), REALTIME_BRANCH_ALL_ROOM]).emit(event, payload);
      return true;
    } catch (error) {
      this.logger.warn(`Failed to emit "${event}" to branch ${branchId}: ${this.formatError(error)}`);
      return false;
    }
  }

  emitToUser<T>(userId: string, event: string, payload: T): boolean {
    if (!this.server) {
      this.logger.warn(`Socket.IO server not initialized; skipped event "${event}"`);
      return false;
    }

    try {
      this.server.to(getUserRoom(userId)).emit(event, payload);
      return true;
    } catch (error) {
      this.logger.warn(`Failed to emit "${event}" to user ${userId}: ${this.formatError(error)}`);
      return false;
    }
  }

  emitDeliveryCreated(payload: DeliveryCreatedEvent): boolean {
    return this.emitToBranch(payload.branchId, REALTIME_EVENTS.DELIVERY_CREATED, payload);
  }

  emitDeliveryStatusUpdated(payload: DeliveryStatusUpdatedEvent): boolean {
    return this.emitToBranch(payload.branchId, REALTIME_EVENTS.DELIVERY_STATUS_UPDATED, payload);
  }

  emitInventoryUpdated(payload: InventoryUpdatedEvent): boolean {
    return this.emitToBranch(payload.branchId, REALTIME_EVENTS.INVENTORY_UPDATED, payload);
  }

  emitReportStatusUpdated(userId: string, payload: ReportStatusUpdatedEvent): boolean {
    return this.emitToUser(userId, REALTIME_EVENTS.REPORT_STATUS_UPDATED, payload);
  }

  private formatError(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
