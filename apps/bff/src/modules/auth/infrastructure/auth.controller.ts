import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CookieOptions, Request, Response } from 'express';
import { AuthenticatedUser } from '../../../shared/infrastructure/security/auth-types';
import { CurrentUser } from '../../../shared/infrastructure/security/current-user.decorator';
import { JwtAuthGuard } from '../../../shared/infrastructure/security/jwt.guard';
import { AuthUseCases } from '../application/auth.use-cases';
import { LoginDto, RefreshDto, VerifySupervisorPinDto } from './auth.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly authUseCases: AuthUseCases) {}

  @Post('login')
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.authUseCases.login({
      identifier: dto.identifier,
      password: dto.password,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    this.setAuthCookies(res, result.accessToken, result.refreshToken);

    if (req.headers['x-client-platform'] === 'web') {
      return { accessToken: result.accessToken, user: result.user };
    }
    return result;
  }

  @Post('refresh')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  async refresh(@Body() dto: RefreshDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const rawRefreshToken = dto.refreshToken || req.cookies?.['refresh_token'];
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Refresh token ausente');
    }

    const result = await this.authUseCases.refresh({
      rawRefreshToken,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    this.setAuthCookies(res, result.accessToken, result.refreshToken);

    if (req.headers['x-client-platform'] === 'web') {
      return { accessToken: result.accessToken, user: result.user };
    }
    return result;
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Body() dto: RefreshDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const rawRefreshToken = dto.refreshToken || req.cookies?.['refresh_token'];
    await this.authUseCases.logout(rawRefreshToken);
    const cookieOpts = this.getBaseCookieOptions();
    res.clearCookie('access_token', cookieOpts);
    res.clearCookie('refresh_token', cookieOpts);
    return { ok: true };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() user: AuthenticatedUser) {
    return { user: await this.authUseCases.getProfile(user.sub) };
  }

  @Post('verify-supervisor-pin')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  async verifySupervisorPin(
    @Body() dto: VerifySupervisorPinDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.authUseCases.verifySupervisorPin(dto.pin, {
      actorUserId: user.sub,
      branchIds: user.roles.includes('SUPER_ADMIN') ? undefined : user.branchIds,
      supervisorUsername: dto.supervisorUsername,
      ipAddress: req.ip,
    });
  }

  private getBaseCookieOptions(): CookieOptions {
    const isSecure = process.env.COOKIE_SECURE === 'true';
    const sameSite: 'none' | 'lax' = isSecure ? 'none' : 'lax';
    return {
      httpOnly: true,
      secure: isSecure,
      sameSite,
      path: '/',
    };
  }

  private setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
    const base = this.getBaseCookieOptions();
    res.cookie('access_token', accessToken, {
      ...base,
      maxAge: 15 * 60 * 1000,
    });
    res.cookie('refresh_token', refreshToken, {
      ...base,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }
}
