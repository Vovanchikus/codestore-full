import { Injectable } from '@nestjs/common';
import type { Server, Socket } from 'socket.io';
import { AuthenticatedRequestUser } from '../types/auth.types';
import {
  AUTH_SESSION_REVOKED_EVENT,
  AUTH_SESSIONS_CHANGED_EVENT,
  AuthSessionChangePayload,
  getPresenceRoom,
  getPrivateUserRoom,
  PresenceChangedPayload,
  SessionRevokedPayload,
  USER_PRESENCE_CHANGED_EVENT,
} from './presence.constants';

type SocketState = {
  userId: number;
  sessionId: string;
};

@Injectable()
export class PresenceService {
  private server?: Server;
  private readonly socketState = new Map<string, SocketState>();
  private readonly socketIdsByUser = new Map<number, Set<string>>();
  private readonly socketIdsBySession = new Map<string, Set<string>>();

  bindServer(server: Server) {
    this.server = server;
  }

  registerConnection(client: Socket, user: AuthenticatedRequestUser) {
    const wasOnline = this.isUserOnline(user.userId);

    this.socketState.set(client.id, {
      userId: user.userId,
      sessionId: user.sessionId,
    });

    this.addSocket(this.socketIdsByUser, user.userId, client.id);
    this.addSocket(this.socketIdsBySession, user.sessionId, client.id);

    client.join(getPrivateUserRoom(user.userId));
    client.join(getPresenceRoom(user.userId));

    if (!wasOnline) {
      this.emitPresenceChanged({
        userId: user.userId,
        isOnline: true,
        lastSeenAt: new Date().toISOString(),
      });
    }
  }

  unregisterConnection(socketId: string) {
    const state = this.socketState.get(socketId);

    if (!state) {
      return;
    }

    this.socketState.delete(socketId);
    this.removeSocket(this.socketIdsByUser, state.userId, socketId);
    this.removeSocket(this.socketIdsBySession, state.sessionId, socketId);

    if (!this.isUserOnline(state.userId)) {
      this.emitPresenceChanged({
        userId: state.userId,
        isOnline: false,
        lastSeenAt: new Date().toISOString(),
      });
    }
  }

  watchUsers(client: Socket, userIds: number[]) {
    const normalizedUserIds = this.normalizeUserIds(userIds);

    normalizedUserIds.forEach((userId) => {
      client.join(getPresenceRoom(userId));
    });

    return normalizedUserIds;
  }

  unwatchUsers(client: Socket, userIds: number[]) {
    const normalizedUserIds = this.normalizeUserIds(userIds);

    normalizedUserIds.forEach((userId) => {
      client.leave(getPresenceRoom(userId));
    });

    return normalizedUserIds;
  }

  isUserOnline(userId: number) {
    return (this.socketIdsByUser.get(userId)?.size ?? 0) > 0;
  }

  isSessionOnline(sessionId: string) {
    return (this.socketIdsBySession.get(sessionId)?.size ?? 0) > 0;
  }

  emitSessionsChanged(userId: number, payload: AuthSessionChangePayload) {
    this.server
      ?.to(getPrivateUserRoom(userId))
      .emit(AUTH_SESSIONS_CHANGED_EVENT, payload);
  }

  disconnectSession(sessionId: string, payload?: SessionRevokedPayload) {
    const socketIds = [...(this.socketIdsBySession.get(sessionId) ?? [])];

    socketIds.forEach((socketId) => {
      this.disconnectSocket(socketId, payload);
    });
  }

  disconnectUser(userId: number, payload?: SessionRevokedPayload) {
    const socketIds = [...(this.socketIdsByUser.get(userId) ?? [])];

    socketIds.forEach((socketId) => {
      this.disconnectSocket(socketId, payload);
    });
  }

  private emitPresenceChanged(payload: PresenceChangedPayload) {
    if (!this.server) {
      return;
    }

    this.server
      .to(getPresenceRoom(payload.userId))
      .emit(USER_PRESENCE_CHANGED_EVENT, payload);

    this.server
      .to(getPrivateUserRoom(payload.userId))
      .emit(USER_PRESENCE_CHANGED_EVENT, payload);
  }

  private disconnectSocket(socketId: string, payload?: SessionRevokedPayload) {
    if (!this.server) {
      return;
    }

    const socket = this.server.sockets.sockets.get(socketId);

    if (!socket) {
      return;
    }

    if (payload) {
      socket.emit(AUTH_SESSION_REVOKED_EVENT, payload);
      setImmediate(() => socket.disconnect(true));
      return;
    }

    socket.disconnect(true);
  }

  private addSocket<TKey extends number | string>(
    map: Map<TKey, Set<string>>,
    key: TKey,
    socketId: string,
  ) {
    const socketIds = map.get(key) ?? new Set<string>();
    socketIds.add(socketId);
    map.set(key, socketIds);
  }

  private removeSocket<TKey extends number | string>(
    map: Map<TKey, Set<string>>,
    key: TKey,
    socketId: string,
  ) {
    const socketIds = map.get(key);

    if (!socketIds) {
      return;
    }

    socketIds.delete(socketId);

    if (socketIds.size === 0) {
      map.delete(key);
      return;
    }

    map.set(key, socketIds);
  }

  private normalizeUserIds(userIds: number[]) {
    return [...new Set(userIds)].filter(
      (userId) => Number.isInteger(userId) && userId > 0,
    );
  }
}