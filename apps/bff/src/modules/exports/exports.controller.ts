import { Controller, Get, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { AuthenticatedUser } from '../../shared/infrastructure/security/auth-types';
import { CurrentUser } from '../../shared/infrastructure/security/current-user.decorator';
import { JwtAuthGuard } from '../../shared/infrastructure/security/jwt.guard';
import { RequirePermissions } from '../../shared/infrastructure/security/permissions.decorator';
import { PermissionsGuard } from '../../shared/infrastructure/security/permissions.guard';
import { ExportsService } from './exports.service';

@Controller('exports')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions('reports:read')
export class ExportsController {
  constructor(private readonly exportsService: ExportsService) {}

  private dateStamp(): string {
    return new Date().toISOString().slice(0, 10);
  }

  @Get('sales.csv')
  async downloadSalesCsv(@CurrentUser() user: AuthenticatedUser, @Res() res: Response) {
    const csv = await this.exportsService.exportSalesCsv(user);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kora-ventas-${this.dateStamp()}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(csv);
  }

  @Get('inventory.csv')
  async downloadInventoryCsv(@CurrentUser() user: AuthenticatedUser, @Res() res: Response) {
    const csv = await this.exportsService.exportInventoryCsv(user);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kora-inventario-${this.dateStamp()}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(csv);
  }

  @Get('sessions.csv')
  async downloadSessionsCsv(@CurrentUser() user: AuthenticatedUser, @Res() res: Response) {
    const csv = await this.exportsService.exportSessionsCsv(user);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kora-arqueos-${this.dateStamp()}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(csv);
  }

  @Get('backup.json')
  async downloadFullBackup(@CurrentUser() user: AuthenticatedUser, @Res() res: Response) {
    const backup = await this.exportsService.exportFullBackup(user);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kora-respaldo-completo-${this.dateStamp()}.json"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(JSON.stringify(backup, null, 2));
  }
}
