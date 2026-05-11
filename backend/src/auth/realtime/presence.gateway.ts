import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WsException,
} from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { AuthService } from '../auth.service';
import { AuthenticatedRequestUser } from '../types/auth.types';
import {
  REALTIME_NAMESPACE,
  USERS_PRESENCE_UNWATCH_EVENT,
  USERS_PRESENCE_WATCH_EVENT,
} from './presence.constants';
import { PresenceService } from './presence.service';

type AuthenticatedSocket = Socket & {
  data: {
    user?: AuthenticatedRequestUser;
  };
};

type PresenceWatchPayload = {
  userIds: number[];
};

@WebSocketGateway({
  namespace: REALTIME_NAMESPACE,
})
export class PresenceGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(PresenceGateway.name);

  constructor(
    private readonly authService: AuthService,
    private readonly presenceService: PresenceService,
  ) {}

  afterInit(server: Socket['nsp']['server']) {
    this.presenceService.bindServer(server);
  }

  async handleConnection(client: AuthenticatedSocket) {
    const accessToken = this.getAccessToken(client);

    if (!accessToken) {
      client.disconnect(true);
      return;
    }

    try {
      const user = await this.authService.authenticateSocket(accessToken);
      client.data.user = user;
      this.presenceService.registerConnection(client, user);
    } catch (error) {
      this.logger.debug(
        `Socket ${client.id} rejected: ${(error as Error).message}`,
      );
      client.disconnect(true);
    }
  }

  async handleDisconnect(client: AuthenticatedSocket) {
    const user = client.data.user;

    if (!user) {
      return;
    }

    try {
      await this.authService.recordSocketDisconnect(user.userId, user.sessionId);
    } finally {
      this.presenceService.unregisterConnection(client.id);
    }
  }

  @SubscribeMessage(USERS_PRESENCE_WATCH_EVENT)
  handlePresenceWatch(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: PresenceWatchPayload,
  ) {
    this.requireAuthenticatedSocket(client);

    return {
      userIds: this.presenceService.watchUsers(client, this.parseUserIds(payload)),
    };
  }

  @SubscribeMessage(USERS_PRESENCE_UNWATCH_EVENT)
  handlePresenceUnwatch(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: PresenceWatchPayload,
  ) {
    this.requireAuthenticatedSocket(client);

    return {
      userIds: this.presenceService.unwatchUsers(
        client,
        this.parseUserIds(payload),
      ),
    };
  }

  private requireAuthenticatedSocket(client: AuthenticatedSocket) {
    if (!client.data.user) {
      throw new WsException('Сокет не авторизован.');
    }

    return client.data.user;
  }

  private parseUserIds(payload: PresenceWatchPayload) {
    if (!payload || !Array.isArray(payload.userIds)) {
      throw new WsException('Передайте userIds массивом чисел.');
    }

    const userIds = payload.userIds.map((userId) => Number(userId));

    if (userIds.some((userId) => !Number.isInteger(userId) || userId <= 0)) {
      throw new WsException('Каждый userId должен быть положительным числом.');
    }

    return [...new Set(userIds)];
  }

  private getAccessToken(client: AuthenticatedSocket) {
    const handshakeToken = client.handshake.auth?.accessToken;

    if (typeof handshakeToken === 'string' && handshakeToken.trim()) {
      return handshakeToken.trim();
    }

    const legacyToken = client.handshake.auth?.token;

    if (typeof legacyToken === 'string' && legacyToken.trim()) {
      return legacyToken.trim();
    }

    const authorizationHeader = client.handshake.headers.authorization;

    if (
      typeof authorizationHeader === 'string' &&
      authorizationHeader.startsWith('Bearer ')
    ) {
      return authorizationHeader.slice('Bearer '.length).trim();
    }

    return null;
  }
}