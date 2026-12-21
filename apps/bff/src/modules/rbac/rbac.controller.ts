import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { AuthenticatedUser } from '../../shared/infrastructure/security/auth-types';
import { CurrentUser } from '../../shared/infrastructure/security/current-user.decorator';
import { JwtAuthGuard } from '../../shared/infrastructure/security/jwt.guard';
import { RequirePermissions } from '../../shared/infrastructure/security/permissions.decorator';
import { PermissionsGuard } from '../../shared/infrastructure/security/permissions.guard';
import { AssignRoleDto, CreateUserDto, UpdateRolePermissionsDto, UpdateUserStatusDto } from './rbac.dto';
import { RbacService } from './rbac.service';

@Controller('rbac')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class RbacController {
  constructor(private readonly rbacService: RbacService) {}

  @Get('users')
  @RequirePermissions('users:read')
  async listUsers(@CurrentUser() actor: AuthenticatedUser) {
    return { items: await this.rbacService.listUsers(actor) };
  }

  @Post('users')
  @RequirePermissions('users:manage')
  async createUser(@Body() dto: CreateUserDto, @CurrentUser() actor: AuthenticatedUser) {
    return { user: await this.rbacService.createUser(dto, actor) };
  }

  @Patch('users/:id/status')
  @RequirePermissions('users:manage')
  async updateUserStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateUserStatusDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.rbacService.updateUserStatus(id, dto.isActive, actor);
  }

  @Put('users/:id/role')
  @RequirePermissions('users:manage')
  async assignRole(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AssignRoleDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.rbacService.assignRole(id, dto, actor);
  }

  @Get('roles')
  @RequirePermissions('users:read')
  async listRoles() {
    return this.rbacService.listRolesAndPermissions();
  }

  @Put('roles/:code/permissions')
  @RequirePermissions('roles:manage')
  async updateRolePermissions(
    @Param('code') code: string,
    @Body() dto: UpdateRolePermissionsDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.rbacService.updateRolePermissions(code, dto.permissionCodes, actor);
  }

  @Get('branches')
  async listBranches(@CurrentUser() actor: AuthenticatedUser) {
    return { items: await this.rbacService.listBranches(actor) };
  }
}
