import { DeliveryStatus } from '@prisma/client';

export const MOVEMENT_REFERENCE_TYPE_DELIVERY_ORDER = 'DELIVERY_ORDER';
export const ORDER_CODE_PREFIX = 'DO';
export const ORDER_CODE_MAX_RETRIES = 5;

export const ALLOWED_DELIVERY_TRANSITIONS: Readonly<
  Record<DeliveryStatus, readonly DeliveryStatus[]>
> = {
  [DeliveryStatus.PENDING]: [DeliveryStatus.PICKING, DeliveryStatus.FAILED],
  [DeliveryStatus.PICKING]: [DeliveryStatus.SHIPPING, DeliveryStatus.FAILED],
  [DeliveryStatus.SHIPPING]: [DeliveryStatus.DELIVERED, DeliveryStatus.FAILED],
  [DeliveryStatus.DELIVERED]: [],
  [DeliveryStatus.FAILED]: [],
};

export const TERMINAL_DELIVERY_STATUSES: ReadonlySet<DeliveryStatus> = new Set([
  DeliveryStatus.DELIVERED,
  DeliveryStatus.FAILED,
]);
