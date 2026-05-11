import { Role } from '../../common/enums/role.enum';

export type AuthJwtPayload = {
  sub: number;
  name: string;
  role: Role;
  sid: string;
};

export type SessionContext = {
  ipAddress?: string;
  userAgent?: string;
};

export type AuthenticatedRequestUser = {
  userId: number;
  name: string;
  role: Role;
  sessionId: string;
};

export type AuthTokens = {
  access_token: string;
  refresh_token: string;
};
