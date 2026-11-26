import { Module } from '@nestjs/common';
import { AuthUseCases } from './application/auth.use-cases';
import { AUTH_REPOSITORY_PORT } from './domain/auth.port';
import { AuthController } from './infrastructure/auth.controller';
import { PgAuthRepository } from './infrastructure/pg-auth.repository';

@Module({
  controllers: [AuthController],
  providers: [
    AuthUseCases,
    {
      provide: AUTH_REPOSITORY_PORT,
      useClass: PgAuthRepository,
    },
  ],
  exports: [AuthUseCases],
})
export class AuthModule {}
