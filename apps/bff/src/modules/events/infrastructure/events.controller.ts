import { Controller, Get, MessageEvent, Param, Post, Sse, UseGuards } from '@nestjs/common';
import { map, Observable } from 'rxjs';
import { JwtAuthGuard } from '../../../shared/infrastructure/security/jwt.guard';
import { RequirePermissions } from '../../../shared/infrastructure/security/permissions.decorator';
import { PermissionsGuard } from '../../../shared/infrastructure/security/permissions.guard';
import { OutboxRelayService } from '../application/outbox-relay.service';
import { RedisEventBusAdapter } from './redis-event-bus.adapter';

@Controller('events')
export class EventsController {
  constructor(
    private readonly outboxRelay: OutboxRelayService,
    private readonly busAdapter: RedisEventBusAdapter,
  ) {}

  /**
   * Real-time Server-Sent Events (SSE) stream so multiple POS/Warehouse screens stay synced immediately.
   */
  @Sse('stream')
  stream(): Observable<MessageEvent> {
    return this.busAdapter.realtimeStream$.pipe(
      map((evt) => ({
        type: evt.topic,
        data: evt,
      })),
    );
  }

  @Get('stats')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('audit:read')
  async getStats() {
    return this.outboxRelay.getStats();
  }

  @Get('dlq')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('audit:read')
  async listDlq() {
    return { items: await this.outboxRelay.listDlq(50) };
  }

  @Post('dlq/:id/reprocess')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  async reprocessDlq(@Param('id') id: string) {
    return this.outboxRelay.reprocessDlqEvent(id);
  }
}
