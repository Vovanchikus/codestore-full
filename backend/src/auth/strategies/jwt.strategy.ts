import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { EnvironmentVariables } from '../../config/env.validation';
import { AuthService } from '../auth.service';
import { AuthenticatedRequestUser, AuthJwtPayload } from '../types/auth.types';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService<EnvironmentVariables, true>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: configService.get('JWT_ACCESS_SECRET', { infer: true }),
    });
  }

  async validate(payload: AuthJwtPayload): Promise<AuthenticatedRequestUser> {
    try {
      return await this.authService.validateAccessTokenPayload(payload, {
        touchActivity: true,
      });
    } catch (error) {
      throw new UnauthorizedException((error as Error).message);
    }
  }
}
