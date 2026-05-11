import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PresenceService } from '../auth/realtime/presence.service';
import { PrismaService } from '../prisma/prisma.service';

type UserWithSessionProbe = {
  id: number;
  name: string;
  email: string;
  role: string;
  createdAt: Date;
  lastSeenAt: Date | null;
  sessions: Array<{ id: string }>;
};

@Injectable()
export class UserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly presenceService: PresenceService,
  ) {}

  // Получение информации о текущем пользователе
  async getMe(userId: number) {
    const now = new Date();
    const [user, activeSessions] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          createdAt: true,
          lastSeenAt: true,
          sessions: {
            where: this.getActiveSessionWhere(now),
            select: { id: true },
          },
        },
      }),
      this.prisma.authSession.count({
        where: {
          userId,
          ...this.getActiveSessionWhere(now),
        },
      }),
    ]);

    if (!user) {
      return null;
    }

    return {
      ...this.mapUser(user),
      activeSessions,
    };
  }

  // Получение информации о пользователе по ID
  async getUserById(id: number) {
    const now = new Date();
    const [user, activeSessions] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          createdAt: true,
          lastSeenAt: true,
          sessions: {
            where: this.getActiveSessionWhere(now),
            select: { id: true },
          },
        },
      }),
      this.prisma.authSession.count({
        where: {
          userId: id,
          ...this.getActiveSessionWhere(now),
        },
      }),
    ]);

    if (!user) {
      return null;
    }

    return {
      ...this.mapUser(user),
      activeSessions,
    };
  }

  // Получение списка всех пользователей
  async getAllUsers() {
    const users = await this.prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
        lastSeenAt: true,
        sessions: {
          where: this.getActiveSessionWhere(new Date()),
          select: { id: true },
          take: 1,
        },
      },
    });

    return users.map((user) => this.mapUser(user));
  }

  private getActiveSessionWhere(now: Date): Prisma.AuthSessionWhereInput {
    return {
      revokedAt: null,
      expiresAt: { gt: now },
    };
  }

  private mapUser(user: UserWithSessionProbe) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
      lastSeenAt: user.lastSeenAt,
      isOnline: this.presenceService.isUserOnline(user.id),
    };
  }
}
