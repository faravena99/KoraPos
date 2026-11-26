import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AuthenticatedUser } from '../../shared/infrastructure/security/auth-types';
import { CurrentUser } from '../../shared/infrastructure/security/current-user.decorator';
import { JwtAuthGuard } from '../../shared/infrastructure/security/jwt.guard';
import { RequirePermissions } from '../../shared/infrastructure/security/permissions.decorator';
import { PermissionsGuard } from '../../shared/infrastructure/security/permissions.guard';
import { CreateProductDto } from './catalog.dto';
import { CatalogService } from './catalog.service';

@Controller('catalog')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get('reference')
  async getReference() {
    return this.catalogService.getReferenceData();
  }

  @Get('products')
  @RequirePermissions('catalog:read')
  async listProducts(
    @Query('q') q?: string,
    @Query('categoryId') categoryId?: string,
    @Query('warehouseId') warehouseId?: string,
  ) {
    return { items: await this.catalogService.listProducts(q, categoryId, warehouseId) };
  }

  @Get('scan/:code')
  @RequirePermissions('catalog:read')
  async scanCode(@Param('code') code: string, @Query('warehouseId') warehouseId?: string) {
    return { product: await this.catalogService.scanCode(code, warehouseId) };
  }

  @Post('products')
  @RequirePermissions('catalog:write')
  async createProduct(@Body() dto: CreateProductDto, @CurrentUser() user: AuthenticatedUser) {
    return { product: await this.catalogService.createProduct(dto, user.sub) };
  }
}
