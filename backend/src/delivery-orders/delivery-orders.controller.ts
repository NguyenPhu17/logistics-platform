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
import { DeliveryOrdersService } from './delivery-orders.service';
import {
  DeliveryOrderDetail,
  DeliveryOrderSummary,
  DeliveryOrderUserSummary,
  DeliveryStatusHistoryItem,
  PaginatedResponse,
} from './delivery-orders.types';
import { AssignDeliveryOrderDto } from './dto/assign-delivery-order.dto';
import { CreateDeliveryOrderDto } from './dto/create-delivery-order.dto';
import { QueryDeliveryAssigneesDto } from './dto/query-delivery-assignees.dto';
import { QueryDeliveryOrdersDto } from './dto/query-delivery-orders.dto';
import { UpdateDeliveryOrderStatusDto } from './dto/update-delivery-order-status.dto';

@Controller('delivery-orders')
@UseGuards(RolesGuard, BranchScopeGuard)
export class DeliveryOrdersController {
  constructor(private readonly deliveryOrdersService: DeliveryOrdersService) {}

  @Get()
  @BranchScope({ source: 'query', field: 'branchId' })
  findAll(
    @Query() query: QueryDeliveryOrdersDto,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<PaginatedResponse<DeliveryOrderSummary>> {
    return this.deliveryOrdersService.findAll(query, currentUser);
  }

  @Get('assignees')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_MANAGER)
  @BranchScope({ source: 'query', field: 'branchId' })
  listAssignees(
    @Query() query: QueryDeliveryAssigneesDto,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<DeliveryOrderUserSummary[]> {
    return this.deliveryOrdersService.listAssignees(query, currentUser);
  }

  @Get(':id')
  findById(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<DeliveryOrderDetail> {
    return this.deliveryOrdersService.findById(id, currentUser);
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_MANAGER, UserRole.DISPATCHER)
  @BranchScope({ source: 'body', field: 'branchId', required: true })
  create(
    @Body() dto: CreateDeliveryOrderDto,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<DeliveryOrderDetail> {
    return this.deliveryOrdersService.create(dto, currentUser);
  }

  @Patch(':id/assign')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_MANAGER)
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignDeliveryOrderDto,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<DeliveryOrderDetail> {
    return this.deliveryOrdersService.assign(id, dto, currentUser);
  }

  @Patch(':id/status')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_MANAGER, UserRole.DISPATCHER)
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDeliveryOrderStatusDto,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<DeliveryOrderDetail> {
    return this.deliveryOrdersService.updateStatus(id, dto, currentUser);
  }

  @Get(':id/history')
  getHistory(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<DeliveryStatusHistoryItem[]> {
    return this.deliveryOrdersService.getHistory(id, currentUser);
  }
}
