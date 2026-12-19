import type {
  CreateProductPayload,
  PaginatedResponse,
  ProductItem,
  QueryProductsParams,
  UpdateProductPayload,
} from '../types';
import { httpClient } from './httpClient';

export const productsApi = {
  async listProducts(params: QueryProductsParams = {}): Promise<PaginatedResponse<ProductItem>> {
    const cleanParams: Record<string, string | number | boolean> = {};
    if (params.page !== undefined) {
      cleanParams.page = params.page;
    }
    if (params.limit !== undefined) {
      cleanParams.limit = params.limit;
    }
    const search = params.search?.trim();
    if (search) {
      cleanParams.search = search;
    }
    if (params.isActive !== undefined) {
      cleanParams.isActive = params.isActive;
    }

    const { data } = await httpClient.get<PaginatedResponse<ProductItem>>('/products', {
      params: cleanParams,
    });
    return data;
  },

  async getProduct(id: string): Promise<ProductItem> {
    const { data } = await httpClient.get<ProductItem>(`/products/${id}`);
    return data;
  },

  async createProduct(payload: CreateProductPayload): Promise<ProductItem> {
    const { data } = await httpClient.post<ProductItem>('/products', payload);
    return data;
  },

  async updateProduct(id: string, payload: UpdateProductPayload): Promise<ProductItem> {
    const { data } = await httpClient.patch<ProductItem>(`/products/${id}`, payload);
    return data;
  },

  async deactivateProduct(id: string): Promise<ProductItem> {
    const { data } = await httpClient.delete<ProductItem>(`/products/${id}`);
    return data;
  },
};
