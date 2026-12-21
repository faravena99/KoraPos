import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { AuthenticatedUser } from '../../shared/infrastructure/security/auth-types';
import { CurrentUser } from '../../shared/infrastructure/security/current-user.decorator';
import { JwtAuthGuard } from '../../shared/infrastructure/security/jwt.guard';
import { RequirePermissions } from '../../shared/infrastructure/security/permissions.decorator';
import { PermissionsGuard } from '../../shared/infrastructure/security/permissions.guard';
import { BatchReceiveDto, RegisterMovementDto, TransferStockDto } from './inventory.dto';
import { InventoryService } from './inventory.service';

@Controller('inventory')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('overview')
  @RequirePermissions('inventory:read')
  async getOverview(
    @CurrentUser() user: AuthenticatedUser,
    @Query('q') q?: string,
    @Query('lowStockOnly') lowStockOnly?: string,
  ) {
    return this.inventoryService.getMultiLocationOverview(user, q, lowStockOnly === 'true');
  }

  @Get('stock')
  @RequirePermissions('inventory:read')
  async getStock(
    @CurrentUser() user: AuthenticatedUser,
    @Query('warehouseId') warehouseId?: string,
    @Query('lowStockOnly') lowStockOnly?: string,
  ) {
    return { items: await this.inventoryService.getStock(user, warehouseId, lowStockOnly === 'true') };
  }

  @Get('kardex')
  @RequirePermissions('inventory:read')
  async getKardex(
    @CurrentUser() user: AuthenticatedUser,
    @Query('warehouseId') warehouseId?: string,
    @Query('productId') productId?: string,
    @Query('limit') limit?: number,
  ) {
    return {
      items: await this.inventoryService.getKardex(user, warehouseId, productId, limit ? Number(limit) : 100),
    };
  }

  @Post('movements')
  @RequirePermissions('inventory:entry:create')
  async registerMovement(@Body() dto: RegisterMovementDto, @CurrentUser() user: AuthenticatedUser) {
    return this.inventoryService.registerMovement(dto, user);
  }

  @Post('batch-receive')
  @RequirePermissions('inventory:entry:create')
  async batchReceive(@Body() dto: BatchReceiveDto, @CurrentUser() user: AuthenticatedUser) {
    return this.inventoryService.batchReceive(dto, user);
  }

  @Post('transfer')
  @RequirePermissions('inventory:transfer')
  async transferStock(@Body() dto: TransferStockDto, @CurrentUser() user: AuthenticatedUser) {
    return this.inventoryService.transferStock(dto, user);
  }
}
