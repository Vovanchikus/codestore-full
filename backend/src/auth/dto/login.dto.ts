import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Логин должен быть строкой.' })
  @IsNotEmpty({ message: 'Поле name обязательно.' })
  @MinLength(3, { message: 'Поле name должно содержать минимум 3 символа.' })
  @MaxLength(120, {
    message: 'Поле name не должно превышать 120 символов.',
  })
  name!: string;

  @IsString({ message: 'Пароль должен быть строкой.' })
  @IsNotEmpty({ message: 'Пароль обязателен.' })
  @MinLength(8, { message: 'Пароль должен содержать минимум 8 символов.' })
  @MaxLength(128, {
    message: 'Пароль не должен превышать 128 символов.',
  })
  password!: string;
}
