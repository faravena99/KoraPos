import { Global, Module } from '@nestjs/common';
import { PasswordHasherService } from '../security/password-hasher.service';
import { DatabaseService } from './database.service';

@Global()
@Module({
  providers: [PasswordHasherService, DatabaseService],
  exports: [PasswordHasherService, DatabaseService],
})
export class DatabaseModule {}
