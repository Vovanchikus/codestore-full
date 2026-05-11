export const REALTIME_NAMESPACE = '/realtime';

export const USERS_PRESENCE_WATCH_EVENT = 'users:presence.watch';
export const USERS_PRESENCE_UNWATCH_EVENT = 'users:presence.unwatch';
export const USER_PRESENCE_CHANGED_EVENT = 'users:presence.changed';
export const AUTH_SESSIONS_CHANGED_EVENT = 'auth:sessions.changed';
export const AUTH_SESSION_REVOKED_EVENT = 'auth:session.revoked';

export type AuthSessionChangeReason =
  | 'login'
  | 'refresh'
  | 'logout'
  | 'logout-all'
  | 'revoked';

export type SessionRevokedReason = Extract<
  AuthSessionChangeReason,
  'logout' | 'logout-all' | 'revoked'
>;

export type PresenceChangedPayload = {
  userId: number;
  isOnline: boolean;
  lastSeenAt: string;
};

export type AuthSessionChangePayload = {
  userId: number;
  reason: AuthSessionChangeReason;
  sessionId?: string;
  revokedSessionIds?: string[];
  occurredAt: string;
};

export type SessionRevokedPayload = {
  reason: SessionRevokedReason;
  sessionId?: string;
  revokedSessionIds?: string[];
  occurredAt: string;
};

export function getPresenceRoom(userId: number) {
  return `presence:user:${userId}`;
}

export function getPrivateUserRoom(userId: number) {
  return `private:user:${userId}`;
}