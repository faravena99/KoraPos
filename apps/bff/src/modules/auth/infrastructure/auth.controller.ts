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
import { Request, Response } from 'express';
import { AuthenticatedUser } from '../../../shared/infrastructure/security/auth-types';
import { CurrentUser } from '../../../shared/infrastructure/security/current-user.decorator';
import { JwtAuthGuard } from '../../../shared/infrastructure/security/jwt.guard';
import { AuthUseCases } from '../application/auth.use-cases';
import { LoginDto, RefreshDto, VerifySupervisorPinDto } from './auth.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly authUseCases: AuthUseCases) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.authUseCases.login({
      identifier: dto.identifier,
      password: dto.password,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    this.setAuthCookies(res, result.accessToken, result.refreshToken);
    return result;
  }

  @Post('refresh')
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
    return result;
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Body() dto: RefreshDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const rawRefreshToken = dto.refreshToken || req.cookies?.['refresh_token'];
    await this.authUseCases.logout(rawRefreshToken);
    res.clearCookie('access_token');
    res.clearCookie('refresh_token');
    return { ok: true };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() user: AuthenticatedUser) {
    return { user: await this.authUseCases.getProfile(user.sub) };
  }

  @Post('verify-supervisor-pin')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async verifySupervisorPin(@Body() dto: VerifySupervisorPinDto) {
    return this.authUseCases.verifySupervisorPin(dto.pin);
  }

  private setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
    const isSecure = process.env.COOKIE_SECURE === 'true';
    const sameSite = isSecure ? 'none' : 'lax';
    res.cookie('access_token', accessToken, {
      httpOnly: true,
      secure: isSecure,
      sameSite,
      maxAge: 15 * 60 * 1000,
    });
    res.cookie('refresh_token', refreshToken, {
      httpOnly: true,
      secure: isSecure,
      sameSite,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }
}
