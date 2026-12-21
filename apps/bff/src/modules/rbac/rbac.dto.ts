import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateUserDto {
  @IsEmail()
  @MaxLength(160)
  email: string;

  @IsString()
  @MinLength(3)
  @MaxLength(64)
  username: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(140)
  fullName: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/, {
    message: 'La contraseña debe incluir al menos una mayúscula, una minúscula y un número',
  })
  password: string;

  @IsString()
  @IsOptional()
  @MinLength(4)
  @MaxLength(12)
  @Matches(/^\d+$/, { message: 'El PIN de supervisor debe ser numérico' })
  supervisorPin?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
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
  @MaxLength(40)
  roleCode: string;

  @IsUUID()
  @IsOptional()
  branchId?: string;
}

export class UpdateRolePermissionsDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  permissionCodes: string[];
}
