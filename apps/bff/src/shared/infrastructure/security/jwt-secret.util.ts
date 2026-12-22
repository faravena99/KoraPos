import { Logger } from '@nestjs/common';
import { randomBytes } from 'crypto';

const logger = new Logger('JwtSecret');
let ephemeralDevSecret: string | null = null;

/**
 * Returns the JWT access secret from environment variables.
 * - In production: fails fast if JWT_ACCESS_SECRET is missing or shorter than 32 characters.
 * - In development/test: generates an ephemeral in-memory random key per process (zero hardcoded literals).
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

  if (!ephemeralDevSecret) {
    ephemeralDevSecret = randomBytes(32).toString('hex');
    logger.warn(
      'JWT_ACCESS_SECRET not set (or < 32 chars); generated an ephemeral random secret for this local process.',
    );
  }

  return secret && secret.length >= 16 ? secret : ephemeralDevSecret;
}
