import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { AuthenticatedUser } from '../../shared/infrastructure/security/auth-types';
import { CurrentUser } from '../../shared/infrastructure/security/current-user.decorator';
import { JwtAuthGuard } from '../../shared/infrastructure/security/jwt.guard';
import { RequirePermissions } from '../../shared/infrastructure/security/permissions.decorator';
import { PermissionsGuard } from '../../shared/infrastructure/security/permissions.guard';
import { UpdateTenantPlanDto } from './tenants.dto';
import { TenantsService } from './tenants.service';

@Controller('tenants')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class TenantsController {
  constructor(private readonly tenantsService: TenantsService) {}

  @Get('current')
  async getCurrent(@CurrentUser() user: AuthenticatedUser) {
    return this.tenantsService.getCurrentTenantOverview(user);
  }

  @Put('plan')
  @RequirePermissions('settings:manage')
  async updatePlan(@Body() dto: UpdateTenantPlanDto, @CurrentUser() user: AuthenticatedUser) {
    return this.tenantsService.updateTenantPlan(dto, user);
  }
}
