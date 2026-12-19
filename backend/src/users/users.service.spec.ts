import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { plainToInstance } from 'class-transformer';
import { PrismaService } from '../prisma/prisma.service';
import { QueryUsersDto } from './dto/query-users.dto';
import { UsersService } from './users.service';

const BRANCH_HN = {
  id: '11111111-1111-1111-1111-111111111111',
  code: 'WH-HN-01',
  name: 'Kho Tổng Hà Nội',
};

describe('UsersService', () => {
  let service: UsersService;
  let prisma: {
    user: {
      findMany: jest.Mock;
      count: jest.Mock;
      findUnique: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    branch: {
      findUnique: jest.Mock;
    };
  };

  beforeEach(async () => {
    prisma = {
      user: {
        findMany: jest.fn(),
        count: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      branch: {
        findUnique: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [UsersService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  it('returns paginated users matching filters without passwordHash', async () => {
    const now = new Date();
    prisma.user.findMany.mockResolvedValue([
      {
        id: 'u1',
        email: 'manager.hn@logistics.local',
        fullName: 'Manager HN',
        role: UserRole.WAREHOUSE_MANAGER,
        branchId: BRANCH_HN.id,
        branch: BRANCH_HN,
        isActive: false,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    prisma.user.count.mockResolvedValue(1);

    const query = plainToInstance(QueryUsersDto, {
      page: '2',
      limit: '10',
      branchId: BRANCH_HN.id,
      role: UserRole.WAREHOUSE_MANAGER,
      isActive: 'false',
    });

    expect(query.isActive).toBe(false);

    const result = await service.findAll(query);

    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          branchId: BRANCH_HN.id,
          role: UserRole.WAREHOUSE_MANAGER,
          isActive: false,
        },
        skip: 10,
        take: 10,
      }),
    );
    expect(result).toEqual({
      data: [
        {
          id: 'u1',
          email: 'manager.hn@logistics.local',
          fullName: 'Manager HN',
          role: UserRole.WAREHOUSE_MANAGER,
          branchId: BRANCH_HN.id,
          branch: BRANCH_HN,
          isActive: false,
          createdAt: now,
          updatedAt: now,
        },
      ],
      total: 1,
      page: 2,
      limit: 10,
    });
  });

  it('creates a non-ADMIN user with valid branch and bcrypt-hashed password', async () => {
    const now = new Date();
    prisma.branch.findUnique.mockResolvedValue({ id: BRANCH_HN.id });
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'new-user-id',
      email: data.email,
      fullName: data.fullName,
      role: data.role,
      branchId: data.branchId,
      branch: BRANCH_HN,
      isActive: data.isActive,
      createdAt: now,
      updatedAt: now,
    }));

    const created = await service.create({
      email: 'NewUser@logistics.local',
      password: 'StrongPassword123!',
      fullName: 'Nhân viên mới',
      role: UserRole.DISPATCHER,
      branchId: BRANCH_HN.id,
    });

    const createArgs = prisma.user.create.mock.calls[0][0] as {
      data: { passwordHash: string; email: string; isActive: boolean };
    };
    expect(createArgs.data.email).toBe('newuser@logistics.local');
    expect(createArgs.data.isActive).toBe(true);
    expect(await bcrypt.compare('StrongPassword123!', createArgs.data.passwordHash)).toBe(true);
    expect((created as unknown as Record<string, unknown>).passwordHash).toBeUndefined();
  });

  it('rejects creating duplicate email with 409 Conflict', async () => {
    prisma.branch.findUnique.mockResolvedValue({ id: BRANCH_HN.id });
    prisma.user.findUnique.mockResolvedValue({ id: 'existing-id' });

    await expect(
      service.create({
        email: 'dup@logistics.local',
        password: 'StrongPassword123!',
        fullName: 'Dup User',
        role: UserRole.DISPATCHER,
        branchId: BRANCH_HN.id,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects creating non-ADMIN without branchId (400 Bad Request)', async () => {
    await expect(
      service.create({
        email: 'nobranch@logistics.local',
        password: 'StrongPassword123!',
        fullName: 'No Branch User',
        role: UserRole.WAREHOUSE_MANAGER,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects creating user with non-existent branchId (404 Not Found)', async () => {
    prisma.branch.findUnique.mockResolvedValue(null);

    await expect(
      service.create({
        email: 'badbranch@logistics.local',
        password: 'StrongPassword123!',
        fullName: 'Bad Branch User',
        role: UserRole.DISPATCHER,
        branchId: '99999999-9999-9999-9999-999999999999',
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('allows creating ADMIN user with null branchId', async () => {
    const now = new Date();
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({
      id: 'admin-new',
      email: 'admin2@logistics.local',
      fullName: 'Admin 2',
      role: UserRole.ADMIN,
      branchId: null,
      branch: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const result = await service.create({
      email: 'admin2@logistics.local',
      password: 'StrongPassword123!',
      fullName: 'Admin 2',
      role: UserRole.ADMIN,
      branchId: null,
    });

    expect(result.branchId).toBeNull();
    expect(result.branch).toBeNull();
  });

  it('throws 404 Not Found when updating non-existent user', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(
      service.update('99999999-9999-9999-9999-999999999999', { fullName: 'Updated' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects updating role to non-ADMIN without branchId (400 Bad Request)', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'admin-id',
      role: UserRole.ADMIN,
      branchId: null,
    });

    await expect(
      service.update('admin-id', { role: UserRole.WAREHOUSE_MANAGER }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects clearing branchId to null for non-ADMIN user (400 Bad Request)', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'mgr-id',
      role: UserRole.WAREHOUSE_MANAGER,
      branchId: BRANCH_HN.id,
    });

    await expect(service.update('mgr-id', { branchId: null })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('updates user and re-hashes password when provided', async () => {
    const now = new Date();
    prisma.branch.findUnique.mockResolvedValue({ id: BRANCH_HN.id });
    prisma.user.findUnique.mockResolvedValue({
      id: 'mgr-id',
      role: UserRole.WAREHOUSE_MANAGER,
      branchId: BRANCH_HN.id,
    });
    prisma.user.update.mockResolvedValue({
      id: 'mgr-id',
      email: 'manager.hn@logistics.local',
      fullName: 'Updated Name',
      role: UserRole.WAREHOUSE_MANAGER,
      branchId: BRANCH_HN.id,
      branch: BRANCH_HN,
      isActive: false,
      createdAt: now,
      updatedAt: now,
    });

    const updated = await service.update('mgr-id', {
      fullName: 'Updated Name',
      isActive: false,
      password: 'NewPassword123!',
    });

    const updateArgs = prisma.user.update.mock.calls[0][0] as {
      data: { passwordHash: string; fullName: string; isActive: boolean };
    };
    expect(updateArgs.data.fullName).toBe('Updated Name');
    expect(updateArgs.data.isActive).toBe(false);
    expect(await bcrypt.compare('NewPassword123!', updateArgs.data.passwordHash)).toBe(true);
    expect(updated.isActive).toBe(false);
  });
});
