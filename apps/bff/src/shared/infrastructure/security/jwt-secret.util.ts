import { Logger } from '@nestjs/common';

const logger = new Logger('JwtSecret');
const DEV_FALLBACK_SECRET = 'local_dev_access_secret_key_min_32_chars_itdigital_2026';
let warnedDevFallback = false;

/**
 * Returns the JWT access secret.
 * In production, fails fast if missing or shorter than 32 characters.
 */
export function getJwtAccessSecret(): string {
  const secret = process.env.JWT_ACCESS_SECRET?.trim();
  const isProd = process.env.NODE_ENV === 'production';

  if (secret && secret.length >= 32) {
    return secret;
  }

  if (isProd) {
    throw new Error(
      'FATAL SECURITY ERROR: JWT_ACCESS_SECRET must be configured with at least 32 characters in production.',
    );
  }

  if (!warnedDevFallback) {
    logger.warn('JWT_ACCESS_SECRET not set (or < 32 chars); using development-only fallback secret.');
    warnedDevFallback = true;
  }
  return secret || DEV_FALLBACK_SECRET;
}
