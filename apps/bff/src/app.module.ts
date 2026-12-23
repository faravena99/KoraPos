import { Controller, Get, Module, ServiceUnavailableException } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { SkipThrottle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { EventsModule } from './modules/events/events.module';
import { ExportsModule } from './modules/exports/exports.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { PosModule } from './modules/pos/pos.module';
import { RbacModule } from './modules/rbac/rbac.module';
import { ReportsModule } from './modules/reports/reports.module';
import { SettingsModule } from './modules/settings/settings.module';
import { TenantsModule } from './modules/tenants/tenants.module';
import { DatabaseModule } from './shared/infrastructure/database/database.module';
import { DatabaseService } from './shared/infrastructure/database/database.service';
import { getJwtAccessSecret } from './shared/infrastructure/security/jwt-secret.util';
import { RedisAwareThrottlerStorage } from './shared/infrastructure/security/redis-throttler.storage';

@Controller('health')
@SkipThrottle()
class HealthController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  check() {
    return { status: 'ok', service: 'kora-pos-bff', timestamp: new Date().toISOString() };
  }

  @Get('ready')
  async ready() {
    const dbOk = await this.db.ping();
    if (!dbOk) {
      throw new ServiceUnavailableException({ status: 'degraded', database: 'unreachable' });
    }
    return { status: 'ready', database: 'ok', timestamp: new Date().toISOString() };
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60000, limit: 120 }],
      storage: new RedisAwareThrottlerStorage(),
    }),
    JwtModule.registerAsync({
      global: true,
      useFactory: () => ({
        secret: getJwtAccessSecret(),
      }),
    }),
    DatabaseModule,
    EventsModule,
    AuditModule,
    AuthModule,
    RbacModule,
    SettingsModule,
    CatalogModule,
    InventoryModule,
    PosModule,
    ReportsModule,
    ExportsModule,
    TenantsModule,
    IntegrationsModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
