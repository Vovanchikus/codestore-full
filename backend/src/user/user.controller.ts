import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import { UserService } from './user.service';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { NotGuest } from '../common/decorators/not-guest.decorator';

@UseGuards(OptionalJwtAuthGuard, RolesGuard)
@Controller('users')
export class UserController {
  constructor(private userService: UserService) {}

  // Возвращает профиль текущего авторизованного пользователя вместе со статусом активности.
  @NotGuest()
  @Get('me')
  getMe(@Req() req: any) {
    return this.userService.getMe(req.user.userId);
  }

  // Возвращает публичную информацию о пользователе по ID и его текущий online status.
  @Get(':id')
  getById(@Param('id') id: string) {
    return this.userService.getUserById(+id);
  }

  // Возвращает список пользователей с ролями и признаком онлайн-активности.
  @NotGuest()
  @Get()
  getAllUsers() {
    return this.userService.getAllUsers();
  }
}
