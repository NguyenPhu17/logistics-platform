import { ExecutionContext } from '@nestjs/common';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { Prisma, UserRole } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuthUser, BranchScopeGuard, RolesGuard } from '../auth';
import { PrismaService } from '../prisma/prisma.service';
import { BranchesController } from './branches.controller';
import { BranchesService } from './branches.service';
import { CreateBranchDto } from './dto/create-branch.dto';
import { QueryBranchesDto } from './dto/query-branches.dto';

const BRANCH_HN_ID = '11111111-1111-1111-1111-111111111111';
const BRANCH_HCM_ID = '22222222-2222-2222-2222-222222222222';

const ADMIN_USER: AuthUser = {
  id: 'admin-id',
  email: 'admin@logistics.local',
  fullName: 'System Admin',
  role: UserRole.ADMIN,
  branchId: null,
  branch: null,
};

const MANAGER_HN: AuthUser = {
  id: 'mgr-id',
  email: 'manager.hn@logistics.local',
  fullName: 'Manager HN',
  role: UserRole.WAREHOUSE_MANAGER,
  branchId: BRANCH_HN_ID,
  branch: { id: BRANCH_HN_ID, code: 'WH-HN-01', name: 'Kho Tổng Hà Nội' },
};

const DISPATCHER_NO_BRANCH: AuthUser = {
  id: 'disp-id',
  email: 'disp@logistics.local',
  fullName: 'Dispatcher',
  role: UserRole.DISPATCHER,
  branchId: null,
  branch: null,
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
  params: Record<string, unknown> = {},
): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => BranchesController,
    switchToHttp: () => ({
      getRequest: () => ({
        user,
        params,
        query: {},
        body: {},
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('BranchesService', () => {
  let service: BranchesService;
  let prisma: {
    branch: {
      findMany: jest.Mock;
      count: jest.Mock;
      findUnique: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
  };

  beforeEach(async () => {
    prisma = {
      branch: {
        findMany: jest.fn(),
        count: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [BranchesService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<BranchesService>(BranchesService);
  });

  it('returns paginated branches with search and isActive filters for ADMIN', async () => {
    const now = new Date();
    const record = {
      id: BRANCH_HN_ID,
      code: 'WH-HN-01',
      name: 'Kho Tổng Hà Nội',
      address: 'Hà Nội',
      phone: '0241234567',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    prisma.branch.findMany.mockResolvedValue([record]);
    prisma.branch.count.mockResolvedValue(1);

    const query = plainToInstance(QueryBranchesDto, {
      page: '2',
      limit: '10',
      search: '  hn  ',
      isActive: 'true',
    });

    const result = await service.findAll(query, ADMIN_USER);

    expect(query.isActive).toBe(true);
    expect(prisma.branch.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isActive: true,
          OR: [
            { code: { contains: 'hn', mode: 'insensitive' } },
            { name: { contains: 'hn', mode: 'insensitive' } },
          ],
        },
        skip: 10,
        take: 10,
      }),
    );
    expect(result).toEqual({
      data: [record],
      total: 1,
      page: 2,
      limit: 10,
    });
  });

  it('scopes GET /branches to currentUser.branchId for non-ADMIN', async () => {
    prisma.branch.findMany.mockResolvedValue([]);
    prisma.branch.count.mockResolvedValue(0);

    await service.findAll({ page: 1, limit: 20 }, MANAGER_HN);

    expect(prisma.branch.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: BRANCH_HN_ID },
        skip: 0,
        take: 20,
      }),
    );
  });

  it('throws 403 Forbidden when non-ADMIN is missing branchId on findAll', async () => {
    await expect(
      service.findAll({ page: 1, limit: 20 }, DISPATCHER_NO_BRANCH),
    ).rejects.toThrow(ForbiddenException);
  });

  it('returns branch details or throws 404 Not Found', async () => {
    prisma.branch.findUnique.mockResolvedValueOnce(null);
    await expect(service.findOne(BRANCH_HCM_ID)).rejects.toThrow(NotFoundException);

    const now = new Date();
    const record = {
      id: BRANCH_HN_ID,
      code: 'WH-HN-01',
      name: 'Kho Tổng Hà Nội',
      address: 'Hà Nội',
      phone: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    prisma.branch.findUnique.mockResolvedValueOnce(record);
    await expect(service.findOne(BRANCH_HN_ID)).resolves.toEqual(record);
  });

  it('creates a branch with normalized uppercase code', async () => {
    const now = new Date();
    prisma.branch.findUnique.mockResolvedValue(null);
    prisma.branch.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'new-branch',
      ...data,
      createdAt: now,
      updatedAt: now,
    }));

    const dto = plainToInstance(CreateBranchDto, {
      code: '  wh-dn-01  ',
      name: '  Kho Đà Nẵng  ',
      address: '  123 Nguyễn Văn Linh  ',
      phone: '   ',
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);

    const created = await service.create(dto);
    expect(created.code).toBe('WH-DN-01');
    expect(created.name).toBe('Kho Đà Nẵng');
    expect(created.address).toBe('123 Nguyễn Văn Linh');
    expect(created.phone).toBeNull();
    expect(created.isActive).toBe(true);
  });

  it('rejects duplicate branch code on create via pre-check and P2002', async () => {
    prisma.branch.findUnique.mockResolvedValueOnce({ id: BRANCH_HN_ID });
    await expect(
      service.create({ code: 'wh-hn-01', name: 'Dup', address: 'Addr' }),
    ).rejects.toThrow(ConflictException);

    prisma.branch.findUnique.mockResolvedValueOnce(null);
    prisma.branch.create.mockRejectedValueOnce(createUniqueConstraintError());
    await expect(
      service.create({ code: 'wh-hn-01', name: 'Dup', address: 'Addr' }),
    ).rejects.toThrow(ConflictException);
  });

  it('updates branch and rejects duplicate code with 409 Conflict', async () => {
    prisma.branch.findUnique.mockResolvedValueOnce(null);
    await expect(service.update('missing-id', { name: 'X' })).rejects.toThrow(NotFoundException);

    prisma.branch.findUnique
      .mockResolvedValueOnce({ id: BRANCH_HN_ID, code: 'WH-HN-01' })
      .mockResolvedValueOnce({ id: BRANCH_HCM_ID });

    await expect(service.update(BRANCH_HN_ID, { code: 'wh-hcm-01' })).rejects.toThrow(
      ConflictException,
    );

    const now = new Date();
    prisma.branch.findUnique
      .mockResolvedValueOnce({ id: BRANCH_HN_ID, code: 'WH-HN-01' })
      .mockResolvedValueOnce(null);
    prisma.branch.update.mockResolvedValueOnce({
      id: BRANCH_HN_ID,
      code: 'WH-HN-02',
      name: 'Kho Hà Nội Mới',
      address: 'Hà Nội',
      phone: '0900000000',
      isActive: false,
      createdAt: now,
      updatedAt: now,
    });

    const updated = await service.update(BRANCH_HN_ID, {
      code: 'wh-hn-02',
      name: 'Kho Hà Nội Mới',
      isActive: false,
    });
    expect(updated.code).toBe('WH-HN-02');
    expect(updated.isActive).toBe(false);
  });
});

describe('BranchesController guards', () => {
  const reflector = new Reflector();
  const branchScopeGuard = new BranchScopeGuard(reflector);
  const rolesGuard = new RolesGuard(reflector);

  it('allows non-ADMIN to read own branch and blocks other branches with 403', () => {
    const ownCtx = createMockContext(BranchesController.prototype.findOne, MANAGER_HN, {
      id: BRANCH_HN_ID,
    });
    expect(branchScopeGuard.canActivate(ownCtx)).toBe(true);

    const otherCtx = createMockContext(BranchesController.prototype.findOne, MANAGER_HN, {
      id: BRANCH_HCM_ID,
    });
    expect(() => branchScopeGuard.canActivate(otherCtx)).toThrow(ForbiddenException);

    const adminCtx = createMockContext(BranchesController.prototype.findOne, ADMIN_USER, {
      id: BRANCH_HCM_ID,
    });
    expect(branchScopeGuard.canActivate(adminCtx)).toBe(true);
  });

  it('restricts create and update to ADMIN only', () => {
    const createAsManager = createMockContext(BranchesController.prototype.create, MANAGER_HN);
    expect(() => rolesGuard.canActivate(createAsManager)).toThrow(ForbiddenException);

    const updateAsManager = createMockContext(BranchesController.prototype.update, MANAGER_HN);
    expect(() => rolesGuard.canActivate(updateAsManager)).toThrow(ForbiddenException);

    const createAsAdmin = createMockContext(BranchesController.prototype.create, ADMIN_USER);
    expect(rolesGuard.canActivate(createAsAdmin)).toBe(true);
  });
});
