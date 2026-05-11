import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PresenceGateway } from './realtime/presence.gateway';
import { PresenceService } from './realtime/presence.service';
import { JwtStrategy } from './strategies/jwt.strategy';

@Module({
  imports: [PrismaModule, JwtModule.register({})],
  providers: [AuthService, JwtStrategy, PresenceGateway, PresenceService],
  controllers: [AuthController],
  exports: [AuthService, PresenceService],
})
export class AuthModule {}
