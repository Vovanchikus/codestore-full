import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import { Role } from '../common/enums/role.enum';
import { EnvironmentVariables } from '../config/env.validation';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import {
  AuthSessionChangeReason,
  SessionRevokedReason,
} from './realtime/presence.constants';
import { PresenceService } from './realtime/presence.service';
import {
  DEFAULT_BCRYPT_SALT_ROUNDS,
  DEFAULT_REFRESH_TOKEN_EXPIRES_IN,
  durationToMs,
} from './auth.constants';
import {
  AuthenticatedRequestUser,
  AuthJwtPayload,
  AuthTokens,
  SessionContext,
} from './types/auth.types';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<EnvironmentVariables, true>,
    private readonly presenceService: PresenceService,
  ) {}

  async authenticateSocket(accessToken: string) {
    return this.validateAccessToken(accessToken, { touchActivity: true });
  }

  async validateAccessToken(
    accessToken: string,
    options?: { touchActivity?: boolean },
  ): Promise<AuthenticatedRequestUser> {
    try {
      const payload = await this.jwtService.verifyAsync<AuthJwtPayload>(
        accessToken,
        {
          secret: this.accessTokenSecret,
        },
      );

      return this.validateAccessTokenPayload(payload, options);
    } catch {
      throw new UnauthorizedException(
        'Access token недействителен или истек. Выполните вход заново.',
      );
    }
  }

  async validateAccessTokenPayload(
    payload: AuthJwtPayload,
    options?: { touchActivity?: boolean },
  ): Promise<AuthenticatedRequestUser> {
    const session = await this.prisma.authSession.findFirst({
      where: {
        id: payload.sid,
        userId: payload.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        lastActivityAt: true,
        user: {
          select: {
            id: true,
            name: true,
            role: true,
          },
        },
      },
    });

    if (!session) {
      throw new UnauthorizedException('Сессия недействительна или завершена.');
    }

    if (options?.touchActivity ?? true) {
      await this.touchSessionActivity(
        session.user.id,
        session.id,
        session.lastActivityAt,
      );
    }

    return {
      userId: session.user.id,
      name: session.user.name,
      role: session.user.role as Role,
      sessionId: session.id,
    };
  }

  async recordSocketDisconnect(userId: number, sessionId: string) {
    const now = new Date();

    await this.prisma.$transaction([
      this.prisma.authSession.updateMany({
        where: {
          id: sessionId,
          userId,
          revokedAt: null,
        },
        data: { lastActivityAt: now },
      }),
      this.prisma.user.updateMany({
        where: { id: userId },
        data: { lastSeenAt: now },
      }),
    ]);
  }

  async registerUser(dto: RegisterDto) {
    if (!dto) {
      throw new BadRequestException(
        'Тело запроса обязательно. Передайте name, email и password в JSON body.',
      );
    }

    const { name, email, password } = dto;

    if (!name || !email || !password) {
      throw new BadRequestException('Поля name, email и password обязательны.');
    }

    const [existingEmail, existingName] = await Promise.all([
      this.prisma.user.findUnique({ where: { email } }),
      this.prisma.user.findFirst({ where: { name } }),
    ]);

    if (existingEmail) {
      throw new ConflictException('Пользователь с таким email уже существует');
    }

    if (existingName) {
      throw new ConflictException('Пользователь с таким именем уже существует');
    }

    const hashedPassword = await bcrypt.hash(password, this.saltRounds);
    const user = await this.prisma.user.create({
      data: {
        name,
        email,
        password: hashedPassword,
      },
    });

    return this.buildUserProfile(user.id);
  }

  async loginUser(dto: LoginDto, context: SessionContext) {
    if (!dto) {
      throw new BadRequestException(
        'Тело запроса обязательно. Передайте name и password в JSON body.',
      );
    }

    const user = await this.validateUserCredentials(dto);
    const sessionId = randomUUID();
    const tokens = await this.getTokens(
      user.id,
      user.name,
      user.role as Role,
      sessionId,
    );

    await this.createSession(user.id, sessionId, tokens.refresh_token, context);

    this.emitSessionsChanged(user.id, 'login', { sessionId });

    return {
      ...tokens,
      user: await this.buildUserProfile(user.id, { forceOnline: true }),
    };
  }

  async refresh(refreshToken: string | undefined, context: SessionContext) {
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token отсутствует.');
    }

    const payload = await this.verifyRefreshToken(refreshToken);
    const session = await this.prisma.authSession.findFirst({
      where: {
        id: payload.sid,
        userId: payload.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: { user: true },
    });

    if (!session) {
      throw new UnauthorizedException(
        'Сессия истекла или была завершена. Выполните вход заново.',
      );
    }

    const isMatch = await bcrypt.compare(
      refreshToken,
      session.refreshTokenHash,
    );

    if (!isMatch) {
      await this.revokeSession(session.id, session.user.id, 'revoked');
      throw new UnauthorizedException(
        'Refresh token недействителен. Выполните вход заново.',
      );
    }

    const tokens = await this.getTokens(
      session.user.id,
      session.user.name,
      session.user.role as Role,
      session.id,
    );

    await this.rotateSession(
      session.id,
      session.user.id,
      tokens.refresh_token,
      context,
    );

    this.emitSessionsChanged(session.user.id, 'refresh', {
      sessionId: session.id,
    });

    return {
      ...tokens,
      user: await this.buildUserProfile(session.user.id, { forceOnline: true }),
    };
  }

  async logoutCurrentSession(params: {
    refreshToken?: string;
    userId?: number;
    sessionId?: string;
  }) {
    const sessionId = await this.resolveSessionId(params);

    if (!sessionId) {
      return { message: 'Сессия уже завершена.' };
    }

    const session = await this.prisma.authSession.findFirst({
      where: {
        id: sessionId,
        ...(params.userId ? { userId: params.userId } : {}),
        revokedAt: null,
      },
      select: {
        id: true,
        userId: true,
      },
    });

    if (!session) {
      return { message: 'Сессия уже завершена.' };
    }

    await this.prisma.authSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    this.emitSessionsChanged(session.userId, 'logout', {
      sessionId: session.id,
    });

    this.presenceService.disconnectSession(session.id, {
      reason: 'logout',
      sessionId: session.id,
      occurredAt: new Date().toISOString(),
    });

    return { message: 'Текущая сессия завершена.' };
  }

  async logoutAllSessions(userId: number) {
    const sessions = await this.prisma.authSession.findMany({
      where: {
        userId,
        revokedAt: null,
      },
      select: { id: true },
    });

    const revoked = await this.prisma.authSession.updateMany({
      where: {
        userId,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    const revokedSessionIds = sessions.map((session) => session.id);

    if (revokedSessionIds.length > 0) {
      this.emitSessionsChanged(userId, 'logout-all', {
        revokedSessionIds,
      });

      this.presenceService.disconnectUser(userId, {
        reason: 'logout-all',
        revokedSessionIds,
        occurredAt: new Date().toISOString(),
      });
    }

    return {
      message: 'Все активные сессии завершены.',
      revokedSessions: revoked.count,
    };
  }

  async listUserSessions(userId: number, currentSessionId?: string) {
    const sessions = await this.prisma.authSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { lastActivityAt: 'desc' },
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        lastActivityAt: true,
        expiresAt: true,
      },
    });

    return sessions.map((session) => ({
      id: session.id,
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
      createdAt: session.createdAt,
      lastActivityAt: session.lastActivityAt,
      expiresAt: session.expiresAt,
      isCurrent: session.id === currentSessionId,
      isOnline: this.presenceService.isSessionOnline(session.id),
    }));
  }

  private async validateUserCredentials(dto: LoginDto) {
    const { name, password } = dto;

    if (!name || !password) {
      throw new UnauthorizedException('Поля name и password обязательны.');
    }

    const loginIsEmail = name.includes('@');
    const user = await this.prisma.user.findFirst({
      where: loginIsEmail ? { email: name.toLowerCase() } : { name },
    });

    if (!user) {
      throw new UnauthorizedException('Пользователь не найден.');
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      throw new UnauthorizedException('Неверный пароль.');
    }

    return user;
  }

  private async getTokens(
    userId: number,
    name: string,
    role: Role,
    sessionId: string,
  ): Promise<AuthTokens> {
    const payload: AuthJwtPayload = {
      sub: userId,
      name,
      role,
      sid: sessionId,
    };

    const [access_token, refresh_token] = await Promise.all([
      this.jwtService.signAsync(payload, {
        secret: this.accessTokenSecret,
        expiresIn: this.accessTokenExpiresIn,
      }),
      this.jwtService.signAsync(payload, {
        secret: this.refreshTokenSecret,
        expiresIn: this.refreshTokenExpiresIn,
      }),
    ]);

    return {
      access_token,
      refresh_token,
    };
  }

  private async createSession(
    userId: number,
    sessionId: string,
    refreshToken: string,
    context: SessionContext,
  ) {
    const refreshTokenHash = await bcrypt.hash(refreshToken, this.saltRounds);
    const now = new Date();

    await this.prisma.$transaction([
      this.prisma.authSession.create({
        data: {
          id: sessionId,
          userId,
          refreshTokenHash,
          userAgent: context.userAgent,
          ipAddress: context.ipAddress,
          expiresAt: new Date(now.getTime() + this.refreshTokenLifetimeMs),
          lastActivityAt: now,
        },
      }),
      this.prisma.user.update({
        where: { id: userId },
        data: { lastSeenAt: now },
      }),
    ]);
  }

  private async rotateSession(
    sessionId: string,
    userId: number,
    refreshToken: string,
    context: SessionContext,
  ) {
    const refreshTokenHash = await bcrypt.hash(refreshToken, this.saltRounds);
    const now = new Date();

    await this.prisma.$transaction([
      this.prisma.authSession.update({
        where: { id: sessionId },
        data: {
          refreshTokenHash,
          userAgent: context.userAgent,
          ipAddress: context.ipAddress,
          expiresAt: new Date(now.getTime() + this.refreshTokenLifetimeMs),
          lastActivityAt: now,
        },
      }),
      this.prisma.user.update({
        where: { id: userId },
        data: { lastSeenAt: now },
      }),
    ]);
  }

  private async revokeSession(
    sessionId: string,
    userId: number,
    reason: SessionRevokedReason,
  ) {
    await this.prisma.authSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    this.emitSessionsChanged(userId, 'revoked', { sessionId });

    this.presenceService.disconnectSession(sessionId, {
      reason,
      sessionId,
      occurredAt: new Date().toISOString(),
    });
  }

  private async buildUserProfile(
    userId: number,
    options?: { forceOnline?: boolean },
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
        lastSeenAt: true,
        sessions: {
          where: {
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          select: { id: true },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException('Пользователь не найден.');
    }

    const activeSessions = user.sessions.length;

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
      lastSeenAt: user.lastSeenAt,
      activeSessions,
      isOnline:
        options?.forceOnline === true || this.presenceService.isUserOnline(user.id),
    };
  }

  private async touchSessionActivity(
    userId: number,
    sessionId: string,
    lastActivityAt?: Date,
  ) {
    const now = new Date();
    const touchInterval = this.configService.get(
      'AUTH_ACTIVITY_TOUCH_INTERVAL_MS',
      { infer: true },
    );

    if (
      lastActivityAt &&
      now.getTime() - lastActivityAt.getTime() < touchInterval
    ) {
      return;
    }

    await this.prisma.$transaction([
      this.prisma.authSession.updateMany({
        where: {
          id: sessionId,
          userId,
          revokedAt: null,
        },
        data: { lastActivityAt: now },
      }),
      this.prisma.user.updateMany({
        where: { id: userId },
        data: { lastSeenAt: now },
      }),
    ]);
  }

  private async verifyRefreshToken(token: string): Promise<AuthJwtPayload> {
    try {
      return await this.jwtService.verifyAsync<AuthJwtPayload>(token, {
        secret: this.refreshTokenSecret,
      });
    } catch {
      throw new UnauthorizedException(
        'Refresh token недействителен или истек. Выполните вход заново.',
      );
    }
  }

  private async resolveSessionId(params: {
    refreshToken?: string;
    userId?: number;
    sessionId?: string;
  }) {
    if (params.sessionId) {
      return params.sessionId;
    }

    if (!params.refreshToken) {
      return null;
    }

    try {
      const payload = await this.jwtService.verifyAsync<AuthJwtPayload>(
        params.refreshToken,
        {
          secret: this.refreshTokenSecret,
          ignoreExpiration: true,
        },
      );

      if (params.userId && payload.sub !== params.userId) {
        return null;
      }

      return payload.sid;
    } catch {
      return null;
    }
  }

  private get accessTokenSecret() {
    return this.configService.get('JWT_ACCESS_SECRET', { infer: true });
  }

  private get refreshTokenSecret() {
    return this.configService.get('JWT_REFRESH_SECRET', { infer: true });
  }

  private get accessTokenExpiresIn() {
    return this.configService.get('JWT_ACCESS_EXPIRES_IN', { infer: true });
  }

  private get refreshTokenExpiresIn() {
    return this.configService.get('JWT_REFRESH_EXPIRES_IN', { infer: true });
  }

  private get refreshTokenLifetimeMs() {
    return durationToMs(
      this.configService.get('JWT_REFRESH_EXPIRES_IN', { infer: true }) ??
        DEFAULT_REFRESH_TOKEN_EXPIRES_IN,
    );
  }

  private get saltRounds() {
    return (
      this.configService.get('BCRYPT_SALT_ROUNDS', { infer: true }) ??
      DEFAULT_BCRYPT_SALT_ROUNDS
    );
  }

  private emitSessionsChanged(
    userId: number,
    reason: AuthSessionChangeReason,
    details: {
      sessionId?: string;
      revokedSessionIds?: string[];
    },
  ) {
    this.presenceService.emitSessionsChanged(userId, {
      userId,
      reason,
      sessionId: details.sessionId,
      revokedSessionIds: details.revokedSessionIds,
      occurredAt: new Date().toISOString(),
    });
  }
}
