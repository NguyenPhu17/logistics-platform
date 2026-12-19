import { IsUUID } from 'class-validator';

export class AssignDeliveryOrderDto {
  @IsUUID()
  assignedTo!: string;
}
