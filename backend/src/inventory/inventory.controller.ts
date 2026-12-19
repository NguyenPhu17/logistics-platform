import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
import { AdjustInventoryDto } from './dto/adjust-inventory.dto';
import { ExportInventoryDto } from './dto/export-inventory.dto';
import { ImportInventoryDto } from './dto/import-inventory.dto';
import { QueryInventorySummaryDto } from './dto/query-inventory-summary.dto';
import { QueryMovementsDto } from './dto/query-movements.dto';
import { InventoryService } from './inventory.service';
import {
  AdjustInventoryResult,
  ExportInventoryResult,
  ImportInventoryResult,
  InventorySummaryItem,
  PaginatedResponse,
  StockMovementItem,
} from './inventory.types';

@Controller('inventory')
@UseGuards(RolesGuard, BranchScopeGuard)
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('summary')
  @BranchScope({ source: 'query', field: 'branchId' })
  getSummary(
    @Query() query: QueryInventorySummaryDto,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<PaginatedResponse<InventorySummaryItem>> {
    return this.inventoryService.getSummary(query, currentUser);
  }

  @Post('import')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_MANAGER)
  @BranchScope({ source: 'body', field: 'branchId', required: true })
  importStock(
    @Body() dto: ImportInventoryDto,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<ImportInventoryResult> {
    return this.inventoryService.importStock(dto, currentUser);
  }

  @Post('export')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_MANAGER)
  @BranchScope({ source: 'body', field: 'branchId', required: true })
  exportStock(
    @Body() dto: ExportInventoryDto,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<ExportInventoryResult> {
    return this.inventoryService.exportStock(dto, currentUser);
  }

  @Post('adjust')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_MANAGER)
  @BranchScope({ source: 'body', field: 'branchId', required: false })
  adjustStock(
    @Body() dto: AdjustInventoryDto,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<AdjustInventoryResult> {
    return this.inventoryService.adjustStock(dto, currentUser);
  }

  @Get('movements')
  @BranchScope({ source: 'query', field: 'branchId' })
  findMovements(
    @Query() query: QueryMovementsDto,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<PaginatedResponse<StockMovementItem>> {
    return this.inventoryService.findMovements(query, currentUser);
  }
}
