import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProductDto } from './dto/create-product.dto';
import { QueryProductsDto } from './dto/query-products.dto';
import { UpdateProductDto } from './dto/update-product.dto';

export interface ProductItem {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  unit: string;
  minStockThreshold: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaginatedProductsResponse {
  data: ProductItem[];
  total: number;
  page: number;
  limit: number;
}

const PRODUCT_SELECT = {
  id: true,
  sku: true,
  name: true,
  description: true,
  unit: true,
  minStockThreshold: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(query: QueryProductsDto): Promise<PaginatedProductsResponse> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.ProductWhereInput = {};

    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }

    const search = query.search?.trim();
    if (search) {
      where.OR = [
        { sku: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [data, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        select: PRODUCT_SELECT,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.product.count({ where }),
    ]);

    return {
      data,
      total,
      page,
      limit,
    };
  }

  async findOne(id: string): Promise<ProductItem> {
    const product = await this.prisma.product.findUnique({
      where: { id },
      select: PRODUCT_SELECT,
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    return product;
  }

  async create(dto: CreateProductDto): Promise<ProductItem> {
    const sku = dto.sku.trim().toUpperCase();

    const existing = await this.prisma.product.findUnique({
      where: { sku },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(`Product SKU "${sku}" already exists`);
    }

    try {
      return await this.prisma.product.create({
        data: {
          sku,
          name: dto.name.trim(),
          description: dto.description ?? null,
          unit: dto.unit.trim(),
          minStockThreshold: dto.minStockThreshold ?? 0,
          isActive: dto.isActive ?? true,
        },
        select: PRODUCT_SELECT,
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException(`Product SKU "${sku}" already exists`);
      }
      throw error;
    }
  }

  async update(id: string, dto: UpdateProductDto): Promise<ProductItem> {
    const existing = await this.prisma.product.findUnique({
      where: { id },
      select: {
        id: true,
        sku: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('Product not found');
    }

    const data: Prisma.ProductUpdateInput = {};
    let nextSku = existing.sku;

    if (dto.sku !== undefined) {
      nextSku = dto.sku.trim().toUpperCase();
      if (nextSku !== existing.sku) {
        const duplicate = await this.prisma.product.findUnique({
          where: { sku: nextSku },
          select: { id: true },
        });
        if (duplicate) {
          throw new ConflictException(`Product SKU "${nextSku}" already exists`);
        }
      }
      data.sku = nextSku;
    }

    if (dto.name !== undefined) {
      data.name = dto.name.trim();
    }
    if (dto.description !== undefined) {
      data.description = dto.description;
    }
    if (dto.unit !== undefined) {
      data.unit = dto.unit.trim();
    }
    if (dto.minStockThreshold !== undefined) {
      data.minStockThreshold = dto.minStockThreshold;
    }
    if (dto.isActive !== undefined) {
      data.isActive = dto.isActive;
    }

    try {
      return await this.prisma.product.update({
        where: { id },
        data,
        select: PRODUCT_SELECT,
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException(`Product SKU "${nextSku}" already exists`);
      }
      throw error;
    }
  }

  async deactivate(id: string): Promise<ProductItem> {
    const existing = await this.prisma.product.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException('Product not found');
    }

    return this.prisma.product.update({
      where: { id },
      data: { isActive: false },
      select: PRODUCT_SELECT,
    });
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
    );
  }
}
