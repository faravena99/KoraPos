import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';

export class OpenCashSessionDto {
  @IsUUID()
  cashRegisterId: string;

  @IsNumber()
  @Min(0)
  openingAmount: number;
}

export class CloseCashSessionDto {
  @IsNumber()
  @Min(0)
  countedAmount: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  cardCountedAmount?: number;

  @IsString()
  @IsOptional()
  notes?: string;
}

export class CreateCashDrawerMovementDto {
  @IsIn(['CASH_IN', 'CASH_OUT', 'EXPENSE'])
  movementType: 'CASH_IN' | 'CASH_OUT' | 'EXPENSE';

  @IsNumber()
  @Min(1)
  amount: number;

  @IsString()
  @IsNotEmpty()
  reason: string;
}

export class SaleItemInputDto {
  @IsUUID()
  productId: string;

  @IsNumber()
  @Min(0.001)
  quantity: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  discountAmount?: number;
}

export class SalePaymentInputDto {
  @IsUUID()
  paymentMethodId: string;

  @IsNumber()
  @Min(0.01)
  amount: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  tenderedAmount?: number;

  @IsString()
  @IsOptional()
  referenceCode?: string;
}

export class CreateSaleDto {
  @IsUUID()
  cashSessionId: string;

  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => SaleItemInputDto)
  items: SaleItemInputDto[];

  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => SalePaymentInputDto)
  payments: SalePaymentInputDto[];

  @IsString()
  @IsOptional()
  supervisorPin?: string;
}

export class VoidSaleDto {
  @IsString()
  @IsNotEmpty()
  reason: string;

  @IsString()
  @IsOptional()
  supervisorPin?: string;
}
