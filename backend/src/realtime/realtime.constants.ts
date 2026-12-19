export const REALTIME_NAMESPACE = '/realtime';
export const REALTIME_BRANCH_ALL_ROOM = 'branch:all';
export const REALTIME_REDIS_REPORT_CHANNEL = 'realtime:report.status_updated';

export const REALTIME_EVENTS = {
  DELIVERY_CREATED: 'delivery.created',
  DELIVERY_STATUS_UPDATED: 'delivery.status_updated',
  INVENTORY_UPDATED: 'inventory.updated',
  REPORT_STATUS_UPDATED: 'report.status_updated',
} as const;

export function getBranchRoom(branchId: string): string {
  return `branch:${branchId}`;
}

export function getUserRoom(userId: string): string {
  return `user:${userId}`;
}

export function resolveCorsOrigin(corsOrigin?: string): string[] | false {
  if (!corsOrigin) {
    return false;
  }

  const origins = corsOrigin
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  return origins.length > 0 ? origins : false;
}
