import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Request, Response } from 'express';
import { EnvironmentVariables } from '../config/env.validation';
import { AuthService } from './auth.service';
import {
  durationToMs,
  REFRESH_TOKEN_COOKIE_NAME,
  REFRESH_TOKEN_COOKIE_PATH,
} from './auth.constants';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from './guards/optional-jwt-auth.guard';
import { AuthenticatedRequestUser, SessionContext } from './types/auth.types';

type AuthenticatedRequest = Request & { user?: AuthenticatedRequestUser };

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService<EnvironmentVariables, true>,
  ) {}

  private get refreshCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure:
        this.configService.get('NODE_ENV', { infer: true }) === 'production',
      sameSite: 'lax',
      path: REFRESH_TOKEN_COOKIE_PATH,
      maxAge: durationToMs(
        this.configService.get('JWT_REFRESH_EXPIRES_IN', { infer: true }),
      ),
    };
  }

  // Создает нового пользователя и сохраняет базовый профиль без автоматического входа.
  @Post('register')
  async registerUser(@Body() dto: RegisterDto) {
    return this.authService.registerUser(dto);
  }

  // Проверяет логин и пароль, создает серверную сессию и выдает новую пару токенов.
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.authService.loginUser(
      dto,
      this.getSessionContext(req),
    );

    this.setRefreshCookie(res, tokens.refresh_token);

    return {
      access_token: tokens.access_token,
      user: tokens.user,
    };
  }

  // Ротирует refresh token в cookie и продлевает текущую сессию без повторного логина.
  @Post('refresh')
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.authService.refresh(
      req.cookies?.[REFRESH_TOKEN_COOKIE_NAME],
      this.getSessionContext(req),
    );

    this.setRefreshCookie(res, tokens.refresh_token);

    return {
      access_token: tokens.access_token,
      user: tokens.user,
    };
  }

  // Завершает только текущую сессию пользователя и очищает refresh cookie.
  @Post('logout')
  @UseGuards(OptionalJwtAuthGuard)
  async logout(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.logoutCurrentSession({
      refreshToken: req.cookies?.[REFRESH_TOKEN_COOKIE_NAME],
      userId: req.user?.userId,
      sessionId: req.user?.sessionId,
    });

    this.clearRefreshCookie(res);

    return result;
  }

  // Возвращает список активных сессий пользователя по устройствам и браузерам.
  @Get('sessions')
  @UseGuards(JwtAuthGuard)
  getSessions(@Req() req: AuthenticatedRequest) {
    return this.authService.listUserSessions(
      req.user!.userId,
      req.user!.sessionId,
    );
  }

  // Завершает все активные сессии пользователя на всех устройствах.
  @Post('logout-all')
  @UseGuards(JwtAuthGuard)
  async logoutAll(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.logoutAllSessions(req.user!.userId);

    this.clearRefreshCookie(res);

    return result;
  }

  private getSessionContext(req: Request): SessionContext {
    const forwardedFor = req.headers['x-forwarded-for'];
    const ipAddress = Array.isArray(forwardedFor)
      ? forwardedFor[0]
      : typeof forwardedFor === 'string'
        ? forwardedFor.split(',')[0]?.trim()
        : req.ip;
    const userAgent = req.get('user-agent')?.trim();

    return {
      ipAddress: ipAddress || undefined,
      userAgent: userAgent || undefined,
    };
  }

  private setRefreshCookie(res: Response, refreshToken: string) {
    res.cookie(
      REFRESH_TOKEN_COOKIE_NAME,
      refreshToken,
      this.refreshCookieOptions,
    );
  }

  private clearRefreshCookie(res: Response) {
    res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, this.refreshCookieOptions);
  }
}
