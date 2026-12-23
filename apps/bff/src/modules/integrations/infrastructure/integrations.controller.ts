import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { AuthenticatedUser } from '../../../shared/infrastructure/security/auth-types';
import { CurrentUser } from '../../../shared/infrastructure/security/current-user.decorator';
import { JwtAuthGuard } from '../../../shared/infrastructure/security/jwt.guard';
import { RequirePermissions } from '../../../shared/infrastructure/security/permissions.decorator';
import { PermissionsGuard } from '../../../shared/infrastructure/security/permissions.guard';
import { IntegrationsService } from '../application/integrations.service';
import { TerminalChargeDto } from './integrations.dto';

@Controller('integrations')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class IntegrationsController {
  constructor(private readonly integrationsService: IntegrationsService) {}

  @Get('dte')
  @RequirePermissions('reports:read')
  async listDte(@CurrentUser() user: AuthenticatedUser, @Query('limit') limit?: number) {
    return this.integrationsService.listDteDocuments(user, limit ? Number(limit) : 30);
  }

  @Get('daily-summary')
  @RequirePermissions('reports:read')
  async getDailySummary(@CurrentUser() user: AuthenticatedUser) {
    return this.integrationsService.buildDailyOwnerSummary(user);
  }

  @Post('terminal/charge')
  @RequirePermissions('pos:sale:create')
  async chargeTerminal(@Body() dto: TerminalChargeDto, @CurrentUser() user: AuthenticatedUser) {
    return this.integrationsService.chargePaymentTerminal(dto, user);
  }
}
