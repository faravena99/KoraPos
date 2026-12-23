import { Module } from '@nestjs/common';
import { IntegrationsService } from './application/integrations.service';
import { DTE_PROVIDER_PORT } from './domain/dte-provider.port';
import { PAYMENT_TERMINAL_PORT } from './domain/payment-terminal.port';
import { IntegrationsController } from './infrastructure/integrations.controller';
import { SandboxDteAdapter } from './infrastructure/sandbox-dte.adapter';
import { SandboxPaymentTerminalAdapter } from './infrastructure/sandbox-payment-terminal.adapter';

@Module({
  controllers: [IntegrationsController],
  providers: [
    SandboxDteAdapter,
    SandboxPaymentTerminalAdapter,
    {
      provide: DTE_PROVIDER_PORT,
      useExisting: SandboxDteAdapter,
    },
    {
      provide: PAYMENT_TERMINAL_PORT,
      useExisting: SandboxPaymentTerminalAdapter,
    },
    IntegrationsService,
  ],
  exports: [IntegrationsService, DTE_PROVIDER_PORT, PAYMENT_TERMINAL_PORT],
})
export class IntegrationsModule {}
