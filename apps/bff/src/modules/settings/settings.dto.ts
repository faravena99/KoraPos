import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';

export class UpdatePreferencesDto {
  @IsOptional()
  @IsIn(['light', 'dark', 'system'])
  themeMode?: 'light' | 'dark' | 'system';

  @IsOptional()
  @IsNumber()
  @Min(0.85)
  @Max(1.4)
  fontScale?: number;

  @IsOptional()
  @IsBoolean()
  highContrast?: boolean;

  @IsOptional()
  @IsBoolean()
  soundEffects?: boolean;

  @IsOptional()
  @IsIn(['left', 'right'])
  posDockSide?: 'left' | 'right';

  @IsOptional()
  @IsBoolean()
  showStockInPos?: boolean;

  @IsOptional()
  @IsString()
  locale?: string;
}
