import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class BatchReceiveItemDto {
  @IsUUID()
  productId: string;

  @IsNumber()
  @Min(0.001)
  @Max(1_000_000)
  quantity: number;

  @IsNumber()
  @Min(0)
  @Max(999_999_999)
  @IsOptional()
  unitCost?: number;
}

export class BatchReceiveDto {
  @IsUUID()
  warehouseId: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => BatchReceiveItemDto)
  items: BatchReceiveItemDto[];

  @IsString()
  @IsOptional()
  @MaxLength(255)
  reason?: string;

  @IsUUID()
  @IsOptional()
  supplierId?: string;
}

export class RegisterMovementDto {
  @IsUUID()
  warehouseId: string;

  @IsUUID()
  productId: string;

  @IsIn(['IN_PURCHASE', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'OUT_WASTE'])
  movementType: 'IN_PURCHASE' | 'ADJUSTMENT_IN' | 'ADJUSTMENT_OUT' | 'OUT_WASTE';

  @IsNumber()
  @Min(0.001)
  @Max(1_000_000)
  quantity: number;

  @IsNumber()
  @Min(0)
  @Max(999_999_999)
  @IsOptional()
  unitCost?: number;

  @IsUUID()
  @IsOptional()
  supplierId?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  reason: string;
}

export class TransferStockDto {
  @IsUUID()
  fromWarehouseId: string;

  @IsUUID()
  toWarehouseId: string;

  @IsUUID()
  productId: string;

  @IsNumber()
  @Min(0.001)
  @Max(1_000_000)
  quantity: number;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  reason?: string;
}
