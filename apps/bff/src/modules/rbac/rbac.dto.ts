import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MinLength,
} from 'class-validator';

export class CreateUserDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(3)
  username: string;

  @IsString()
  @IsNotEmpty()
  fullName: string;

  @IsString()
  @MinLength(8)
  password: string;

  @IsString()
  @IsOptional()
  @MinLength(4)
  supervisorPin?: string;

  @IsString()
  @IsNotEmpty()
  roleCode: string;

  @IsUUID()
  @IsOptional()
  branchId?: string;
}

export class UpdateUserStatusDto {
  @IsBoolean()
  isActive: boolean;
}

export class AssignRoleDto {
  @IsString()
  @IsNotEmpty()
  roleCode: string;

  @IsUUID()
  @IsOptional()
  branchId?: string;
}

export class UpdateRolePermissionsDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  permissionCodes: string[];
}
