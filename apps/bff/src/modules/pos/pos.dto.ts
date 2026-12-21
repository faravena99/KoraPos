import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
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

export class OpenCashSessionDto {
  @IsUUID()
  cashRegisterId: string;

  @IsNumber()
  @Min(0)
  @Max(999_999_999)
  openingAmount: number;
}

export class CloseCashSessionDto {
  @IsNumber()
  @Min(0)
  @Max(999_999_999)
  countedAmount: number;

  @IsNumber()
  @Min(0)
  @Max(999_999_999)
  @IsOptional()
  cardCountedAmount?: number;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  notes?: string;

  @IsInt()
  @Min(1)
  @IsOptional()
  expectedVersion?: number;
}

export class CreateCashDrawerMovementDto {
  @IsIn(['CASH_IN', 'CASH_OUT', 'EXPENSE'])
  movementType: 'CASH_IN' | 'CASH_OUT' | 'EXPENSE';

  @IsNumber()
  @Min(1)
  @Max(999_999_999)
  amount: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  reason: string;
}

export class SaleItemInputDto {
  @IsUUID()
  productId: string;

  @IsNumber()
  @Min(0.001)
  @Max(100_000)
  quantity: number;

  @IsNumber()
  @Min(0)
  @Max(999_999_999)
  @IsOptional()
  discountAmount?: number;
}

export class SalePaymentInputDto {
  @IsUUID()
  paymentMethodId: string;

  @IsNumber()
  @Min(0.01)
  @Max(999_999_999)
  amount: number;

  @IsNumber()
  @Min(0)
  @Max(999_999_999)
  @IsOptional()
  tenderedAmount?: number;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  referenceCode?: string;
}

export class CreateSaleDto {
  @IsUUID()
  cashSessionId: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SaleItemInputDto)
  items: SaleItemInputDto[];

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => SalePaymentInputDto)
  payments: SalePaymentInputDto[];

  @IsString()
  @IsOptional()
  @MaxLength(16)
  supervisorPin?: string;

  @IsString()
  @IsOptional()
  @MaxLength(160)
  supervisorUsername?: string;
}

export class VoidSaleDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  reason: string;

  @IsString()
  @IsOptional()
  @MaxLength(16)
  supervisorPin?: string;

  @IsString()
  @IsOptional()
  @MaxLength(160)
  supervisorUsername?: string;
}
