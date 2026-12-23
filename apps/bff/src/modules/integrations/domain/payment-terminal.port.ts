/**
 * Pure Hexagonal Port for Physical Card Payment Terminals
 * (Transbank POS Integrado, Getnet, MercadoPago Point, SumUp).
 */
export interface TerminalChargeInput {
  amount: number;
  branchId: string;
  cashierId: string;
  referenceHint?: string;
}

export interface TerminalChargeResult {
  provider: string;
  approved: boolean;
  authorizationCode: string;
  cardLast4: string;
  referenceCode: string;
}

export const PAYMENT_TERMINAL_PORT = Symbol('PAYMENT_TERMINAL_PORT');

export interface PaymentTerminalPort {
  getProviderName(): string;
  charge(input: TerminalChargeInput): Promise<TerminalChargeResult>;
}
