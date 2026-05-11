export const REFRESH_TOKEN_COOKIE_NAME = 'refresh_token';
export const REFRESH_TOKEN_COOKIE_PATH = '/auth';
export const DEFAULT_BCRYPT_SALT_ROUNDS = 10;
export const DEFAULT_ONLINE_WINDOW_MS = 5 * 60 * 1000;
export const DEFAULT_ACTIVITY_TOUCH_INTERVAL_MS = 60 * 1000;

export type DurationUnit = 'ms' | 's' | 'm' | 'h' | 'd';
export type SupportedDuration = `${number}${DurationUnit}`;

export const DEFAULT_ACCESS_TOKEN_EXPIRES_IN: SupportedDuration = '15m';
export const DEFAULT_REFRESH_TOKEN_EXPIRES_IN: SupportedDuration = '30d';

const DURATION_MULTIPLIER = {
  ms: 1,
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
} as const;

const DURATION_PATTERN = /^\d+(ms|s|m|h|d)$/;

export function isSupportedDuration(value: string): value is SupportedDuration {
  return DURATION_PATTERN.test(value);
}

export function durationToMs(value: SupportedDuration): number {
  if (!isSupportedDuration(value)) {
    throw new Error(`Unsupported duration format: ${value}`);
  }

  const unit = value.replace(/\d+/g, '') as keyof typeof DURATION_MULTIPLIER;
  const amount = Number.parseInt(value, 10);

  return amount * DURATION_MULTIPLIER[unit];
}
