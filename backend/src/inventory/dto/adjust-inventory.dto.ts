import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  NotEquals,
} from 'class-validator';

export class AdjustInventoryDto {
  @IsUUID()
  batchId!: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @Type(() => Number)
  @IsInt()
  @NotEquals(0, { message: 'quantityDelta must not be 0' })
  quantityDelta!: number;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'note is required for inventory adjustments' })
  @MaxLength(1000)
  note!: string;
}
