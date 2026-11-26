import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/infrastructure/security/jwt.guard';
import { RequirePermissions } from '../../shared/infrastructure/security/permissions.decorator';
import { PermissionsGuard } from '../../shared/infrastructure/security/permissions.guard';
import { AuditService } from './audit.service';

@Controller('audit')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermissions('audit:read')
  async list(@Query('limit') limit?: number) {
    return { items: await this.auditService.listRecent(limit ? Number(limit) : 100) };
  }
}
