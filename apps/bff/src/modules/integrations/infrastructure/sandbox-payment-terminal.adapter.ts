import { Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import {
  PaymentTerminalPort,
  TerminalChargeInput,
  TerminalChargeResult,
} from '../domain/payment-terminal.port';

@Injectable()
export class SandboxPaymentTerminalAdapter implements PaymentTerminalPort {
  getProviderName(): string {
    return (process.env.PAYMENT_TERMINAL_PROVIDER || 'SANDBOX_TERMINAL').toUpperCase();
  }

  async charge(input: TerminalChargeInput): Promise<TerminalChargeResult> {
    const authCode = randomBytes(3).toString('hex').toUpperCase();
    const refCode = input.referenceHint?.trim() || `POS-${authCode}`;

    return {
      provider: this.getProviderName(),
      approved: true,
      authorizationCode: authCode,
      cardLast4: '4242',
      referenceCode: refCode,
    };
  }
}
