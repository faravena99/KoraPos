import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateProductDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(48)
  sku: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  description?: string;

  @IsUUID()
  categoryId: string;

  @IsUUID()
  @IsOptional()
  brandId?: string;

  @IsUUID()
  unitId: string;

  @IsUUID()
  taxRateId: string;

  @IsNumber()
  @Min(0)
  @Max(999_999_999)
  basePrice: number;

  @IsNumber()
  @Min(0)
  @Max(999_999_999)
  @IsOptional()
  costPrice?: number;

  @IsNumber()
  @Min(0)
  @Max(1_000_000)
  @IsOptional()
  minStock?: number;

  @IsString()
  @IsOptional()
  @MaxLength(128)
  primaryCode?: string;

  @IsIn(['QR', 'EAN13', 'EAN8', 'UPC', 'CODE128', 'INTERNAL'])
  @IsOptional()
  primaryCodeType?: string;

  @IsUrl({ protocols: ['https'], require_protocol: true }, { message: 'imageUrl debe ser una URL HTTPS válida' })
  @MaxLength(500)
  @IsOptional()
  imageUrl?: string;
}
