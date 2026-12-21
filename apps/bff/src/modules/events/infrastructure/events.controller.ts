import {
  Controller,
  ForbiddenException,
  Get,
  MessageEvent,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Sse,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'crypto';
import { Request } from 'express';
import { filter, finalize, map, Observable } from 'rxjs';
import { AuthenticatedUser } from '../../../shared/infrastructure/security/auth-types';
import { isSuperAdmin } from '../../../shared/infrastructure/security/branch-access.util';
import { CurrentUser } from '../../../shared/infrastructure/security/current-user.decorator';
import { getJwtAccessSecret } from '../../../shared/infrastructure/security/jwt-secret.util';
import { JwtAuthGuard } from '../../../shared/infrastructure/security/jwt.guard';
import { RequirePermissions } from '../../../shared/infrastructure/security/permissions.decorator';
import { PermissionsGuard } from '../../../shared/infrastructure/security/permissions.guard';
import { OutboxRelayService } from '../application/outbox-relay.service';
import { RedisEventBusAdapter } from './redis-event-bus.adapter';

interface StreamTicketEntry {
  user: AuthenticatedUser;
  expiresAt: number;
}

@Controller('events')
export class EventsController {
  private readonly tickets = new Map<string, StreamTicketEntry>();
  private readonly activeStreamsByUser = new Map<string, number>();
  private readonly maxStreamsPerUser = 8;

  constructor(
    private readonly outboxRelay: OutboxRelayService,
    private readonly busAdapter: RedisEventBusAdapter,
    private readonly jwtService: JwtService,
  ) {}

  /**
   * Issues a short-lived (30s), single-use cryptographic ticket so browsers & mobile clients
   * can authenticate EventSource streams without placing long-lived JWTs in URLs.
   */
  @Post('stream-ticket')
  @UseGuards(JwtAuthGuard)
  createStreamTicket(@CurrentUser() user: AuthenticatedUser) {
    const canSubscribe =
      user.permissions.includes('pos:sale:read') || user.permissions.includes('inventory:read');
    if (!canSubscribe) {
      throw new ForbiddenException('Sin permisos para suscribirse a eventos en tiempo real');
    }

    const now = Date.now();
    for (const [key, entry] of this.tickets.entries()) {
      if (entry.expiresAt <= now) this.tickets.delete(key);
    }

    const ticket = randomBytes(32).toString('hex');
    this.tickets.set(ticket, { user, expiresAt: now + 30_000 });
    return { ticket, expiresInSeconds: 30 };
  }

  /**
   * Authenticated Real-time Server-Sent Events (SSE) stream.
   * Requires either a valid single-use `ticket` query param or an authenticated JWT cookie/header.
   * Emits minimal sanitized notifications (no financial Z-report payloads) filtered by branch.
   */
  @Sse('stream')
  async stream(
    @Query('ticket') ticket: string | undefined,
    @Req() req: Request,
  ): Promise<Observable<MessageEvent>> {
    const user = await this.authenticateStream(ticket, req);

    const canSubscribe =
      user.permissions.includes('pos:sale:read') || user.permissions.includes('inventory:read');
    if (!canSubscribe) {
      throw new ForbiddenException('Sin permisos para suscribirse a eventos en tiempo real');
    }

    const currentStreams = this.activeStreamsByUser.get(user.sub) ?? 0;
    if (currentStreams >= this.maxStreamsPerUser) {
      throw new ForbiddenException('Demasiadas conexiones SSE activas para este usuario');
    }
    this.activeStreamsByUser.set(user.sub, currentStreams + 1);

    const userIsSuperAdmin = isSuperAdmin(user);
    const allowedBranches = new Set(user.branchIds || []);

    return this.busAdapter.realtimeStream$.pipe(
      filter((evt) => {
        if (userIsSuperAdmin) return true;
        const evtBranchId = typeof evt.payload?.branchId === 'string' ? evt.payload.branchId : null;
        return !evtBranchId || allowedBranches.has(evtBranchId);
      }),
      map((evt) => ({
        type: evt.topic,
        data: {
          eventId: evt.eventId,
          topic: evt.topic,
          eventType: evt.eventType,
          aggregateId: evt.aggregateId ?? null,
          occurredAt: evt.occurredAt,
        },
      })),
      finalize(() => {
        const remaining = (this.activeStreamsByUser.get(user.sub) ?? 1) - 1;
        if (remaining <= 0) this.activeStreamsByUser.delete(user.sub);
        else this.activeStreamsByUser.set(user.sub, remaining);
      }),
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
  async reprocessDlq(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.outboxRelay.reprocessDlqEvent(id);
  }

  private async authenticateStream(ticket: string | undefined, req: Request): Promise<AuthenticatedUser> {
    if (ticket) {
      const entry = this.tickets.get(ticket);
      this.tickets.delete(ticket); // Single-use ticket
      if (entry && entry.expiresAt > Date.now()) {
        return entry.user;
      }
      throw new UnauthorizedException('Ticket SSE inválido o expirado');
    }

    const authHeader = req.headers.authorization;
    const rawToken =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : typeof req.cookies?.['access_token'] === 'string'
          ? req.cookies['access_token']
          : null;

    if (!rawToken) {
      throw new UnauthorizedException('Autenticación requerida para el stream de eventos');
    }

    try {
      return await this.jwtService.verifyAsync<AuthenticatedUser>(rawToken, {
        secret: getJwtAccessSecret(),
      });
    } catch {
      throw new UnauthorizedException('Sesión expirada o token inválido');
    }
  }
}
