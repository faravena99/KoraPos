import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { AuthenticatedUser } from '../../shared/infrastructure/security/auth-types';
import { CurrentUser } from '../../shared/infrastructure/security/current-user.decorator';
import { JwtAuthGuard } from '../../shared/infrastructure/security/jwt.guard';
import { RequirePermissions } from '../../shared/infrastructure/security/permissions.decorator';
import { PermissionsGuard } from '../../shared/infrastructure/security/permissions.guard';
import {
  CloseCashSessionDto,
  CreateCashDrawerMovementDto,
  CreateSaleDto,
  OpenCashSessionDto,
  VoidSaleDto,
} from './pos.dto';
import { PosService } from './pos.service';

@Controller('pos')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PosController {
  constructor(private readonly posService: PosService) {}

  @Get('sessions/current')
  @RequirePermissions('pos:sale:read')
  async getCurrentSession(@CurrentUser() user: AuthenticatedUser) {
    return { session: await this.posService.getCurrentSession(user) };
  }

  @Get('sessions/history')
  @RequirePermissions('pos:sale:read')
  async listSessionsHistory(@CurrentUser() user: AuthenticatedUser, @Query('limit') limit?: number) {
    return { items: await this.posService.listSessionsHistory(user, limit ? Number(limit) : 20) };
  }

  @Post('sessions/open')
  @RequirePermissions('pos:session:open')
  async openSession(@Body() dto: OpenCashSessionDto, @CurrentUser() user: AuthenticatedUser) {
    return { session: await this.posService.openSession(dto, user) };
  }

  @Post('sessions/:id/close')
  @RequirePermissions('pos:session:close')
  async closeSession(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CloseCashSessionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.posService.closeSession(id, dto, user);
  }

  @Get('sessions/:id/cash-movements')
  @RequirePermissions('pos:sale:read')
  async listCashMovements(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return { items: await this.posService.listCashDrawerMovements(id, user) };
  }

  @Post('sessions/:id/cash-movements')
  @RequirePermissions('pos:session:open')
  async addCashMovement(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CreateCashDrawerMovementDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.posService.addCashDrawerMovement(id, dto, user);
  }

  @Post('sales')
  @RequirePermissions('pos:sale:create')
  async createSale(
    @Body() dto: CreateSaleDto,
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return { sale: await this.posService.createSale(dto, user, idempotencyKey) };
  }

  @Get('sales')
  @RequirePermissions('pos:sale:read')
  async listSales(@CurrentUser() user: AuthenticatedUser, @Query('limit') limit?: number) {
    return { items: await this.posService.listSales(user, limit ? Number(limit) : 50) };
  }

  @Post('sales/:id/void')
  @RequirePermissions('pos:sale:read')
  async voidSale(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: VoidSaleDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.posService.voidSale(id, dto, user);
  }
}
