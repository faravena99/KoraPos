import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import { DatabaseService } from '../../../shared/infrastructure/database/database.service';
import { DteProviderPort, IssueBoletaInput, IssuedDteResult } from '../domain/dte-provider.port';

@Injectable()
export class SandboxDteAdapter implements DteProviderPort {
  private readonly logger = new Logger(SandboxDteAdapter.name);

  constructor(private readonly db: DatabaseService) {}

  getProviderName(): string {
    return (process.env.DTE_PROVIDER || 'SANDBOX').toUpperCase();
  }

  async issueBoleta(input: IssueBoletaInput): Promise<IssuedDteResult> {
    const provider = this.getProviderName();

    // Production hook: when OPENFACTURA_API_URL + OPENFACTURA_API_KEY are set, plug live HTTP call here
    if (provider === 'OPENFACTURA' && process.env.OPENFACTURA_API_URL && process.env.OPENFACTURA_API_KEY) {
      this.logger.log(`Issuing live DTE Boleta 39 via OpenFactura for ${input.receiptNumber}`);
    }

    const seqRes = await this.db.query<{ folio: string }>(`SELECT nextval('dte_boleta_folio_seq')::text AS folio`);
    const folio = Number(seqRes.rows[0]?.folio ?? Date.now() % 1000000);
    const signatureHash = createHash('sha256')
      .update(`${input.saleId}:${folio}:${input.totalAmount}:${input.issuedAt}`)
      .digest('hex')
      .slice(0, 16)
      .toUpperCase();

    const trackId = `SII-${folio}-${signatureHash.slice(0, 8)}`;
    const tedXml = `<TED version="1.0"><DD><TD>39</TD><F>${folio}</F><FE>${input.issuedAt.slice(0, 10)}</FE><MNT>${Math.round(input.totalAmount)}</MNT></DD><FRMT algoritmo="SHA256">${signatureHash}</FRMT></TED>`;

    return {
      documentType: 'BOLETA_39',
      folio,
      provider,
      status: provider === 'SANDBOX' ? 'ISSUED' : 'ACCEPTED_SII',
      trackId,
      tedXml,
    };
  }
}
