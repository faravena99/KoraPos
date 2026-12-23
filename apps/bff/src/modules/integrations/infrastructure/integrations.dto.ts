import { IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class TerminalChargeDto {
  @IsNumber()
  @Min(1)
  @Max(999_999_999)
  amount: number;

  @IsUUID()
  @IsOptional()
  branchId?: string;

  @IsString()
  @IsOptional()
  @MaxLength(80)
  referenceHint?: string;
}
