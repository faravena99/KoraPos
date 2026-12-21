import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { DatabaseService } from '../database/database.service';
import { AuthenticatedUser } from './auth-types';
import { getJwtAccessSecret } from './jwt-secret.util';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    @Optional() private readonly db?: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const { token, source } = this.extractToken(request);
    if (!token) {
      throw new UnauthorizedException('Token de autenticación requerido');
    }

    // CSRF Defense-in-Depth for cookie-authenticated state-changing requests
    if (source === 'cookie' && MUTATING_METHODS.has(request.method.toUpperCase())) {
      this.verifyCsrfHeaders(request);
    }

    let payload: AuthenticatedUser;
    try {
      payload = await this.jwtService.verifyAsync<AuthenticatedUser>(token, {
        secret: getJwtAccessSecret(),
      });
    } catch {
      throw new UnauthorizedException('Sesión expirada o token inválido');
    }

    // Real-time revocation check against active flag & token_version
    if (this.db) {
      const userRes = await this.db.query<{ is_active: boolean; token_version: number }>(
        `SELECT is_active, COALESCE(token_version, 1) AS token_version
         FROM users
         WHERE id = $1 AND deleted_at IS NULL
         LIMIT 1`,
        [payload.sub],
      );
      const userRow = userRes.rows[0];
      if (!userRow || !userRow.is_active) {
        throw new UnauthorizedException('Usuario inactivo o sesión revocada');
      }
      if (payload.tokenVersion !== undefined && userRow.token_version !== payload.tokenVersion) {
        throw new UnauthorizedException('Permisos actualizados o sesión revocada; inicia sesión nuevamente');
      }
    }

    request.user = payload;
    return true;
  }

  private extractToken(req: Request): { token: string | null; source: 'bearer' | 'cookie' | null } {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      return { token: authHeader.slice(7).trim(), source: 'bearer' };
    }
    const cookieToken = req.cookies?.['access_token'];
    if (typeof cookieToken === 'string' && cookieToken.length > 0) {
      return { token: cookieToken, source: 'cookie' };
    }
    return { token: null, source: null };
  }

  private verifyCsrfHeaders(req: Request): void {
    const requestedWith = req.headers['x-requested-with'];
    if (requestedWith !== 'KoraPOS' && requestedWith !== 'XMLHttpRequest') {
      throw new ForbiddenException('Cabecera anti-CSRF requerida para solicitudes autenticadas por cookie');
    }

    const origin = req.headers.origin;
    if (origin) {
      const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:8081,http://localhost:19006')
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);
      if (!allowedOrigins.includes(origin)) {
        throw new ForbiddenException('Origen no autorizado');
      }
    }
  }
}
