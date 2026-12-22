import { IsOptional, IsUUID } from 'class-validator';

export class QueryDeliveryAssigneesDto {
  @IsOptional()
  @IsUUID()
  branchId?: string;
}
