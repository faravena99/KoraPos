/**
 * Pure Hexagonal Port for Chilean SII Electronic Tax Documents (DTE).
 * Swap between Sandbox, OpenFactura (Haulmer), SimpleAPI, or LibreDTE without touching business logic.
 */
export interface IssueBoletaInput {
  saleId: string;
  receiptNumber: string;
  branchName: string;
  subtotalAmount: number;
  taxAmount: number;
  totalAmount: number;
  issuedAt: string;
  items: Array<{ name: string; quantity: number; unitPrice: number; lineTotal: number }>;
}

export interface IssuedDteResult {
  documentType: 'BOLETA_39';
  folio: number;
  provider: string;
  status: 'ISSUED' | 'ACCEPTED_SII';
  trackId: string;
  tedXml: string;
}

export const DTE_PROVIDER_PORT = Symbol('DTE_PROVIDER_PORT');

export interface DteProviderPort {
  getProviderName(): string;
  issueBoleta(input: IssueBoletaInput): Promise<IssuedDteResult>;
}
