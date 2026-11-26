import { IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Min } from 'class-validator';

export class RegisterMovementDto {
  @IsUUID()
  warehouseId: string;

  @IsUUID()
  productId: string;

  @IsIn(['IN_PURCHASE', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'OUT_WASTE'])
  movementType: 'IN_PURCHASE' | 'ADJUSTMENT_IN' | 'ADJUSTMENT_OUT' | 'OUT_WASTE';

  @IsNumber()
  @Min(0.001)
  quantity: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  unitCost?: number;

  @IsUUID()
  @IsOptional()
  supplierId?: string;

  @IsString()
  @IsNotEmpty()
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
  quantity: number;

  @IsString()
  @IsOptional()
  reason?: string;
}
