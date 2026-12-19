import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { AuthUser } from '../auth';
import { PrismaService } from '../prisma/prisma.service';
import { CreateBranchDto } from './dto/create-branch.dto';
import { QueryBranchesDto } from './dto/query-branches.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';

export interface BranchItem {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaginatedBranchesResponse {
  data: BranchItem[];
  total: number;
  page: number;
  limit: number;
}

const BRANCH_SELECT = {
  id: true,
  code: true,
  name: true,
  address: true,
  phone: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class BranchesService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(
    query: QueryBranchesDto,
    currentUser: AuthUser,
  ): Promise<PaginatedBranchesResponse> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.BranchWhereInput = {};

    if (currentUser.role !== UserRole.ADMIN) {
      if (!currentUser.branchId) {
        throw new ForbiddenException('Non-admin account is missing branch assignment');
      }
      where.id = currentUser.branchId;
    }

    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }

    const search = query.search?.trim();
    if (search) {
      where.OR = [
        { code: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [data, total] = await Promise.all([
      this.prisma.branch.findMany({
        where,
        select: BRANCH_SELECT,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.branch.count({ where }),
    ]);

    return {
      data,
      total,
      page,
      limit,
    };
  }

  async findOne(id: string): Promise<BranchItem> {
    const branch = await this.prisma.branch.findUnique({
      where: { id },
      select: BRANCH_SELECT,
    });

    if (!branch) {
      throw new NotFoundException('Branch not found');
    }

    return branch;
  }

  async create(dto: CreateBranchDto): Promise<BranchItem> {
    const code = dto.code.trim().toUpperCase();

    const existing = await this.prisma.branch.findUnique({
      where: { code },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(`Branch code "${code}" already exists`);
    }

    try {
      return await this.prisma.branch.create({
        data: {
          code,
          name: dto.name.trim(),
          address: dto.address.trim(),
          phone: dto.phone ?? null,
          isActive: dto.isActive ?? true,
        },
        select: BRANCH_SELECT,
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException(`Branch code "${code}" already exists`);
      }
      throw error;
    }
  }

  async update(id: string, dto: UpdateBranchDto): Promise<BranchItem> {
    const existing = await this.prisma.branch.findUnique({
      where: { id },
      select: {
        id: true,
        code: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('Branch not found');
    }

    const data: Prisma.BranchUpdateInput = {};
    let nextCode = existing.code;

    if (dto.code !== undefined) {
      nextCode = dto.code.trim().toUpperCase();
      if (nextCode !== existing.code) {
        const duplicate = await this.prisma.branch.findUnique({
          where: { code: nextCode },
          select: { id: true },
        });
        if (duplicate) {
          throw new ConflictException(`Branch code "${nextCode}" already exists`);
        }
      }
      data.code = nextCode;
    }

    if (dto.name !== undefined) {
      data.name = dto.name.trim();
    }
    if (dto.address !== undefined) {
      data.address = dto.address.trim();
    }
    if (dto.phone !== undefined) {
      data.phone = dto.phone;
    }
    if (dto.isActive !== undefined) {
      data.isActive = dto.isActive;
    }

    try {
      return await this.prisma.branch.update({
        where: { id },
        data,
        select: BRANCH_SELECT,
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException(`Branch code "${nextCode}" already exists`);
      }
      throw error;
    }
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
    );
  }
}
