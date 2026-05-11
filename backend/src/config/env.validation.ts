import {
  DEFAULT_ACCESS_TOKEN_EXPIRES_IN,
  DEFAULT_ACTIVITY_TOUCH_INTERVAL_MS,
  DEFAULT_BCRYPT_SALT_ROUNDS,
  DEFAULT_ONLINE_WINDOW_MS,
  DEFAULT_REFRESH_TOKEN_EXPIRES_IN,
  isSupportedDuration,
  SupportedDuration,
} from '../auth/auth.constants';

export type EnvironmentVariables = {
  DATABASE_URL: string;
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  JWT_ACCESS_EXPIRES_IN: SupportedDuration;
  JWT_REFRESH_EXPIRES_IN: SupportedDuration;
  BCRYPT_SALT_ROUNDS: number;
  AUTH_ONLINE_WINDOW_MS: number;
  AUTH_ACTIVITY_TOUCH_INTERVAL_MS: number;
  CORS_ORIGIN: string;
  PORT: number;
  NODE_ENV?: string;
};

function getRequiredString(
  config: Record<string, unknown>,
  key: string,
): string {
  const value = config[key];

  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${key} is required.`);
  }

  return value.trim();
}

function getOptionalString(
  config: Record<string, unknown>,
  key: string,
  fallback: string,
): string {
  const value = config[key];

  if (typeof value !== 'string' || !value.trim()) {
    return fallback;
  }

  return value.trim();
}

function getOptionalPositiveInt(
  config: Record<string, unknown>,
  key: string,
  fallback: number,
): number {
  const value = config[key];

  if (typeof value !== 'string' || !value.trim()) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${key} must be a positive integer.`);
  }

  return parsed;
}

function getDuration(
  config: Record<string, unknown>,
  key: string,
  fallback: SupportedDuration,
): SupportedDuration {
  const value = getOptionalString(config, key, fallback);

  if (!isSupportedDuration(value)) {
    throw new Error(`${key} must use one of the formats: 15m, 7d, 30s.`);
  }

  return value;
}

export function validateEnv(
  config: Record<string, unknown>,
): EnvironmentVariables {
  return {
    DATABASE_URL: getRequiredString(config, 'DATABASE_URL'),
    JWT_ACCESS_SECRET: getRequiredString(config, 'JWT_ACCESS_SECRET'),
    JWT_REFRESH_SECRET: getRequiredString(config, 'JWT_REFRESH_SECRET'),
    JWT_ACCESS_EXPIRES_IN: getDuration(
      config,
      'JWT_ACCESS_EXPIRES_IN',
      DEFAULT_ACCESS_TOKEN_EXPIRES_IN,
    ),
    JWT_REFRESH_EXPIRES_IN: getDuration(
      config,
      'JWT_REFRESH_EXPIRES_IN',
      DEFAULT_REFRESH_TOKEN_EXPIRES_IN,
    ),
    BCRYPT_SALT_ROUNDS: getOptionalPositiveInt(
      config,
      'BCRYPT_SALT_ROUNDS',
      DEFAULT_BCRYPT_SALT_ROUNDS,
    ),
    AUTH_ONLINE_WINDOW_MS: getOptionalPositiveInt(
      config,
      'AUTH_ONLINE_WINDOW_MS',
      DEFAULT_ONLINE_WINDOW_MS,
    ),
    AUTH_ACTIVITY_TOUCH_INTERVAL_MS: getOptionalPositiveInt(
      config,
      'AUTH_ACTIVITY_TOUCH_INTERVAL_MS',
      DEFAULT_ACTIVITY_TOUCH_INTERVAL_MS,
    ),
    CORS_ORIGIN: getOptionalString(
      config,
      'CORS_ORIGIN',
      'http://localhost:5173',
    ),
    PORT: getOptionalPositiveInt(config, 'PORT', 3000),
    NODE_ENV:
      typeof config.NODE_ENV === 'string' ? config.NODE_ENV.trim() : undefined,
  };
}
