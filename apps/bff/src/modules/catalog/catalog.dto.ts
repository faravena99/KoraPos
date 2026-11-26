import { IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Min } from 'class-validator';

export class CreateProductDto {
  @IsString()
  @IsNotEmpty()
  sku: string;

  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsOptional()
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
  basePrice: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  costPrice?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  minStock?: number;

  @IsString()
  @IsOptional()
  primaryCode?: string;

  @IsIn(['QR', 'EAN13', 'EAN8', 'UPC', 'CODE128', 'INTERNAL'])
  @IsOptional()
  primaryCodeType?: string;

  @IsString()
  @IsOptional()
  imageUrl?: string;
}
