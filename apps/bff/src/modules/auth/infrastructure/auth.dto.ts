import { IsNotEmpty, IsOptional, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @IsString()
  @IsNotEmpty()
  identifier: string;

  @IsString()
  @MinLength(6)
  password: string;
}

export class RefreshDto {
  @IsString()
  @IsOptional()
  refreshToken?: string;
}

export class VerifySupervisorPinDto {
  @IsString()
  @MinLength(4)
  pin: string;
}
