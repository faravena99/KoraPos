import { Global, Module } from '@nestjs/common';
import { OutboxRelayService } from './application/outbox-relay.service';
import { EVENT_BUS_PORT } from './domain/event-bus.port';
import { EventsController } from './infrastructure/events.controller';
import { RedisEventBusAdapter } from './infrastructure/redis-event-bus.adapter';

@Global()
@Module({
  controllers: [EventsController],
  providers: [
    RedisEventBusAdapter,
    {
      provide: EVENT_BUS_PORT,
      useExisting: RedisEventBusAdapter,
    },
    OutboxRelayService,
  ],
  exports: [EVENT_BUS_PORT, OutboxRelayService, RedisEventBusAdapter],
})
export class EventsModule {}
