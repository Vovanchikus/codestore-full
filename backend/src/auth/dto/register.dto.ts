import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RegisterDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Имя пользователя должно быть строкой.' })
  @IsNotEmpty({ message: 'Поле name обязательно.' })
  @MinLength(3, {
    message: 'Имя пользователя должно содержать минимум 3 символа.',
  })
  @MaxLength(30, {
    message: 'Имя пользователя не должно превышать 30 символов.',
  })
  name!: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'Укажите корректный email.' })
  @MaxLength(255, { message: 'Email не должен превышать 255 символов.' })
  email!: string;

  @IsString({ message: 'Пароль должен быть строкой.' })
  @IsNotEmpty({ message: 'Пароль обязателен.' })
  @MinLength(8, { message: 'Пароль должен содержать минимум 8 символов.' })
  @MaxLength(128, {
    message: 'Пароль не должен превышать 128 символов.',
  })
  password!: string;
}
