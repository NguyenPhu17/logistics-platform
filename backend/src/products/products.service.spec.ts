import { ExecutionContext } from '@nestjs/common';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { Prisma, UserRole } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuthUser, RolesGuard } from '../auth';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProductDto } from './dto/create-product.dto';
import { QueryProductsDto } from './dto/query-products.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

const PRODUCT_ID_1 = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const PRODUCT_ID_2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

const ADMIN_USER: AuthUser = {
  id: 'admin-id',
  email: 'admin@logistics.local',
  fullName: 'System Admin',
  role: UserRole.ADMIN,
  branchId: null,
  branch: null,
};

const MANAGER_USER: AuthUser = {
  id: 'mgr-id',
  email: 'manager@logistics.local',
  fullName: 'Manager',
  role: UserRole.WAREHOUSE_MANAGER,
  branchId: '11111111-1111-1111-1111-111111111111',
  branch: { id: '11111111-1111-1111-1111-111111111111', code: 'WH-HN-01', name: 'Kho HN' },
};

const DISPATCHER_USER: AuthUser = {
  id: 'disp-id',
  email: 'disp@logistics.local',
  fullName: 'Dispatcher',
  role: UserRole.DISPATCHER,
  branchId: '11111111-1111-1111-1111-111111111111',
  branch: { id: '11111111-1111-1111-1111-111111111111', code: 'WH-HN-01', name: 'Kho HN' },
};

function createUniqueConstraintError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: '6.6.0',
  });
}

function createMockContext(
  handler: object,
  user: AuthUser,
): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => ProductsController,
    switchToHttp: () => ({
      getRequest: () => ({
        user,
        params: {},
        query: {},
        body: {},
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('ProductsService', () => {
  let service: ProductsService;
  let prisma: {
    product: {
      findMany: jest.Mock;
      count: jest.Mock;
      findUnique: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
  };

  beforeEach(async () => {
    prisma = {
      product: {
        findMany: jest.fn(),
        count: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [ProductsService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<ProductsService>(ProductsService);
  });

  it('returns paginated products matching search and isActive filters', async () => {
    const now = new Date();
    const record = {
      id: PRODUCT_ID_1,
      sku: 'SKU-BOX-01',
      name: 'Thùng carton 5 lớp',
      description: 'Đóng gói tiêu chuẩn',
      unit: 'thùng',
      minStockThreshold: 50,
      isActive: false,
      createdAt: now,
      updatedAt: now,
    };
    prisma.product.findMany.mockResolvedValue([record]);
    prisma.product.count.mockResolvedValue(1);

    const query = plainToInstance(QueryProductsDto, {
      page: '2',
      limit: '5',
      search: '  carton  ',
      isActive: 'false',
    });

    const result = await service.findAll(query);

    expect(query.isActive).toBe(false);
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isActive: false,
          OR: [
            { sku: { contains: 'carton', mode: 'insensitive' } },
            { name: { contains: 'carton', mode: 'insensitive' } },
          ],
        },
        skip: 5,
        take: 5,
      }),
    );
    expect(result).toEqual({
      data: [record],
      total: 1,
      page: 2,
      limit: 5,
    });
  });

  it('returns product details or throws 404 Not Found', async () => {
    prisma.product.findUnique.mockResolvedValueOnce(null);
    await expect(service.findOne(PRODUCT_ID_2)).rejects.toThrow(NotFoundException);

    const now = new Date();
    const record = {
      id: PRODUCT_ID_1,
      sku: 'SKU-01',
      name: 'Sản phẩm 1',
      description: null,
      unit: 'hộp',
      minStockThreshold: 10,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    prisma.product.findUnique.mockResolvedValueOnce(record);
    await expect(service.findOne(PRODUCT_ID_1)).resolves.toEqual(record);
  });

  it('creates product with normalized uppercase SKU and validates minStockThreshold >= 0', async () => {
    const invalidDto = plainToInstance(CreateProductDto, {
      sku: 'sku-bad',
      name: 'Invalid',
      unit: 'cái',
      minStockThreshold: -1,
    });
    const invalidErrors = await validate(invalidDto);
    expect(invalidErrors.length).toBeGreaterThan(0);

    const invalidUpdateDto = plainToInstance(UpdateProductDto, {
      minStockThreshold: -5,
    });
    const invalidUpdateErrors = await validate(invalidUpdateDto);
    expect(invalidUpdateErrors.length).toBeGreaterThan(0);

    const validDto = plainToInstance(CreateProductDto, {
      sku: '  sku-new-01  ',
      name: '  Sản phẩm mới  ',
      description: '   ',
      unit: '  hộp  ',
      minStockThreshold: 0,
    });
    const validErrors = await validate(validDto);
    expect(validErrors).toHaveLength(0);

    const now = new Date();
    prisma.product.findUnique.mockResolvedValue(null);
    prisma.product.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'new-product',
      ...data,
      createdAt: now,
      updatedAt: now,
    }));

    const created = await service.create(validDto);
    expect(created.sku).toBe('SKU-NEW-01');
    expect(created.name).toBe('Sản phẩm mới');
    expect(created.description).toBeNull();
    expect(created.unit).toBe('hộp');
    expect(created.minStockThreshold).toBe(0);
    expect(created.isActive).toBe(true);
  });

  it('rejects duplicate SKU on create via pre-check and P2002', async () => {
    prisma.product.findUnique.mockResolvedValueOnce({ id: PRODUCT_ID_1 });
    await expect(
      service.create({ sku: 'sku-01', name: 'Dup', unit: 'hộp' }),
    ).rejects.toThrow(ConflictException);

    prisma.product.findUnique.mockResolvedValueOnce(null);
    prisma.product.create.mockRejectedValueOnce(createUniqueConstraintError());
    await expect(
      service.create({ sku: 'sku-01', name: 'Dup', unit: 'hộp' }),
    ).rejects.toThrow(ConflictException);
  });

  it('updates product and rejects duplicate SKU with 409 Conflict', async () => {
    prisma.product.findUnique.mockResolvedValueOnce(null);
    await expect(service.update('missing-id', { name: 'X' })).rejects.toThrow(NotFoundException);

    prisma.product.findUnique
      .mockResolvedValueOnce({ id: PRODUCT_ID_1, sku: 'SKU-01' })
      .mockResolvedValueOnce({ id: PRODUCT_ID_2 });

    await expect(service.update(PRODUCT_ID_1, { sku: 'sku-02' })).rejects.toThrow(
      ConflictException,
    );

    const now = new Date();
    prisma.product.findUnique
      .mockResolvedValueOnce({ id: PRODUCT_ID_1, sku: 'SKU-01' })
      .mockResolvedValueOnce(null);
    prisma.product.update.mockResolvedValueOnce({
      id: PRODUCT_ID_1,
      sku: 'SKU-01-V2',
      name: 'Updated Product',
      description: 'Mô tả mới',
      unit: 'thùng',
      minStockThreshold: 25,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const updated = await service.update(PRODUCT_ID_1, {
      sku: 'sku-01-v2',
      name: 'Updated Product',
      minStockThreshold: 25,
    });
    expect(updated.sku).toBe('SKU-01-V2');
    expect(updated.minStockThreshold).toBe(25);
  });

  it('soft-deactivates product by setting isActive = false', async () => {
    prisma.product.findUnique.mockResolvedValueOnce(null);
    await expect(service.deactivate('missing-id')).rejects.toThrow(NotFoundException);

    const now = new Date();
    prisma.product.findUnique.mockResolvedValueOnce({ id: PRODUCT_ID_1 });
    prisma.product.update.mockResolvedValueOnce({
      id: PRODUCT_ID_1,
      sku: 'SKU-01',
      name: 'Sản phẩm 1',
      description: null,
      unit: 'hộp',
      minStockThreshold: 10,
      isActive: false,
      createdAt: now,
      updatedAt: now,
    });

    const result = await service.deactivate(PRODUCT_ID_1);
    expect(prisma.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: PRODUCT_ID_1 },
        data: { isActive: false },
      }),
    );
    expect(result.isActive).toBe(false);
  });
});

describe('ProductsController RolesGuard', () => {
  const reflector = new Reflector();
  const rolesGuard = new RolesGuard(reflector);

  it('allows ADMIN and WAREHOUSE_MANAGER to create/update and blocks DISPATCHER', () => {
    expect(rolesGuard.canActivate(createMockContext(ProductsController.prototype.create, ADMIN_USER))).toBe(true);
    expect(rolesGuard.canActivate(createMockContext(ProductsController.prototype.create, MANAGER_USER))).toBe(true);
    expect(() =>
      rolesGuard.canActivate(createMockContext(ProductsController.prototype.create, DISPATCHER_USER)),
    ).toThrow(ForbiddenException);

    expect(rolesGuard.canActivate(createMockContext(ProductsController.prototype.update, MANAGER_USER))).toBe(true);
    expect(() =>
      rolesGuard.canActivate(createMockContext(ProductsController.prototype.update, DISPATCHER_USER)),
    ).toThrow(ForbiddenException);
  });

  it('allows only ADMIN to deactivate products', () => {
    expect(
      rolesGuard.canActivate(createMockContext(ProductsController.prototype.deactivate, ADMIN_USER)),
    ).toBe(true);
    expect(() =>
      rolesGuard.canActivate(createMockContext(ProductsController.prototype.deactivate, MANAGER_USER)),
    ).toThrow(ForbiddenException);
    expect(() =>
      rolesGuard.canActivate(createMockContext(ProductsController.prototype.deactivate, DISPATCHER_USER)),
    ).toThrow(ForbiddenException);
  });
});
