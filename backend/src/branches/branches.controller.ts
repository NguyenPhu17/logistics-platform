import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import {
  AuthUser,
  BranchScope,
  BranchScopeGuard,
  CurrentUser,
  Roles,
  RolesGuard,
} from '../auth';
import {
  BranchItem,
  BranchesService,
  PaginatedBranchesResponse,
} from './branches.service';
import { CreateBranchDto } from './dto/create-branch.dto';
import { QueryBranchesDto } from './dto/query-branches.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';

@Controller('branches')
@UseGuards(RolesGuard, BranchScopeGuard)
export class BranchesController {
  constructor(private readonly branchesService: BranchesService) {}

  @Get()
  findAll(
    @Query() query: QueryBranchesDto,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<PaginatedBranchesResponse> {
    return this.branchesService.findAll(query, currentUser);
  }

  @Get(':id')
  @BranchScope({ source: 'params', field: 'id', required: true })
  findOne(@Param('id', new ParseUUIDPipe()) id: string): Promise<BranchItem> {
    return this.branchesService.findOne(id);
  }

  @Post()
  @Roles(UserRole.ADMIN)
  create(@Body() dto: CreateBranchDto): Promise<BranchItem> {
    return this.branchesService.create(dto);
  }

  @Patch(':id')
  @Roles(UserRole.ADMIN)
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateBranchDto,
  ): Promise<BranchItem> {
    return this.branchesService.update(id, dto);
  }
}
