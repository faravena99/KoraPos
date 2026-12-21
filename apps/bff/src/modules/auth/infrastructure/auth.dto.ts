import { IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  identifier: string;

  @IsString()
  @MinLength(6)
  @MaxLength(128)
  password: string;
}

export class RefreshDto {
  @IsString()
  @IsOptional()
  @MaxLength(256)
  refreshToken?: string;
}

export class VerifySupervisorPinDto {
  @IsString()
  @MinLength(4)
  @MaxLength(16)
  pin: string;

  @IsString()
  @IsOptional()
  @MaxLength(160)
  supervisorUsername?: string;
}
