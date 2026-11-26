import { Injectable } from '@nestjs/common';
import { randomBytes, scrypt, timingSafeEqual } from 'crypto';
import { promisify } from 'util';

const scryptAsync = promisify(scrypt);

@Injectable()
export class PasswordHasherService {
  private readonly keyLength = 64;

  async hash(plainText: string): Promise<string> {
    const salt = randomBytes(16).toString('hex');
    const derived = (await scryptAsync(plainText, salt, this.keyLength)) as Buffer;
    return `scrypt$${salt}$${derived.toString('hex')}`;
  }

  async verify(plainText: string, storedHash: string): Promise<boolean> {
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') {
      return false;
    }
    const [, salt, hashHex] = parts;
    const expected = Buffer.from(hashHex, 'hex');
    const derived = (await scryptAsync(plainText, salt, expected.length)) as Buffer;
    if (expected.length !== derived.length) {
      return false;
    }
    return timingSafeEqual(expected, derived);
  }
}
