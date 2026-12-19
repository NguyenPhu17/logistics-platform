export interface ProductItem {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  unit: string;
  minStockThreshold: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface QueryProductsParams {
  page?: number;
  limit?: number;
  search?: string;
  isActive?: boolean;
}

export interface CreateProductPayload {
  sku: string;
  name: string;
  description?: string | null;
  unit: string;
  minStockThreshold?: number;
  isActive?: boolean;
}

export interface UpdateProductPayload {
  sku?: string;
  name?: string;
  description?: string | null;
  unit?: string;
  minStockThreshold?: number;
  isActive?: boolean;
}
