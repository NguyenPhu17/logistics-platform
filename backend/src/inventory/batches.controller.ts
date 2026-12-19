import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  AuthUser,
  BranchScope,
  BranchScopeGuard,
  CurrentUser,
  RolesGuard,
} from '../auth';
import { QueryBatchesDto } from './dto/query-batches.dto';
import { InventoryService } from './inventory.service';
import { BatchItem, PaginatedResponse } from './inventory.types';

@Controller('batches')
@UseGuards(RolesGuard, BranchScopeGuard)
export class BatchesController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  @BranchScope({ source: 'query', field: 'branchId' })
  findAll(
    @Query() query: QueryBatchesDto,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<PaginatedResponse<BatchItem>> {
    return this.inventoryService.findBatches(query, currentUser);
  }

  @Get(':id')
  findOne(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<BatchItem> {
    return this.inventoryService.findBatchById(id, currentUser);
  }
}
