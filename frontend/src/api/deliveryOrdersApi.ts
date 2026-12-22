import type {
  AssignDeliveryOrderPayload,
  CreateDeliveryOrderPayload,
  DeliveryOrderDetail,
  DeliveryOrderSummary,
  DeliveryOrderUserSummary,
  DeliveryStatusHistoryItem,
  PaginatedResponse,
  QueryDeliveryOrdersParams,
  UpdateDeliveryOrderStatusPayload,
} from '../types';
import { httpClient } from './httpClient';

export const deliveryOrdersApi = {
  async listOrders(
    params: QueryDeliveryOrdersParams = {},
  ): Promise<PaginatedResponse<DeliveryOrderSummary>> {
    const cleanParams: Record<string, string | number | boolean> = {};
    if (params.page !== undefined) {
      cleanParams.page = params.page;
    }
    if (params.limit !== undefined) {
      cleanParams.limit = params.limit;
    }
    if (params.branchId) {
      cleanParams.branchId = params.branchId;
    }
    if (params.status) {
      cleanParams.status = params.status;
    }
    if (params.assignedTo) {
      cleanParams.assignedTo = params.assignedTo;
    }
    const search = params.search?.trim();
    if (search) {
      cleanParams.search = search;
    }

    const { data } = await httpClient.get<PaginatedResponse<DeliveryOrderSummary>>(
      '/delivery-orders',
      { params: cleanParams },
    );
    return data;
  },

  async getOrder(id: string): Promise<DeliveryOrderDetail> {
    const { data } = await httpClient.get<DeliveryOrderDetail>(`/delivery-orders/${id}`);
    return data;
  },

  async createOrder(payload: CreateDeliveryOrderPayload): Promise<DeliveryOrderDetail> {
    const { data } = await httpClient.post<DeliveryOrderDetail>('/delivery-orders', payload);
    return data;
  },

  async assignOrder(
    id: string,
    payload: AssignDeliveryOrderPayload,
  ): Promise<DeliveryOrderDetail> {
    const { data } = await httpClient.patch<DeliveryOrderDetail>(
      `/delivery-orders/${id}/assign`,
      payload,
    );
    return data;
  },

  async updateStatus(
    id: string,
    payload: UpdateDeliveryOrderStatusPayload,
  ): Promise<DeliveryOrderDetail> {
    const { data } = await httpClient.patch<DeliveryOrderDetail>(
      `/delivery-orders/${id}/status`,
      payload,
    );
    return data;
  },

  async getHistory(id: string): Promise<DeliveryStatusHistoryItem[]> {
    const { data } = await httpClient.get<DeliveryStatusHistoryItem[]>(
      `/delivery-orders/${id}/history`,
    );
    return data;
  },

  async listAssignees(branchId?: string): Promise<DeliveryOrderUserSummary[]> {
    const params: Record<string, string> = {};
    if (branchId) {
      params.branchId = branchId;
    }

    const { data } = await httpClient.get<DeliveryOrderUserSummary[]>(
      '/delivery-orders/assignees',
      { params },
    );
    return data;
  },
};
