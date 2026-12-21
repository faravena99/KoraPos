import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { getJwtAccessSecret } from './shared/infrastructure/security/jwt-secret.util';

async function bootstrap() {
  const logger = new Logger('Bootstrap');

  // Fail-fast in production if JWT_ACCESS_SECRET is missing or weak
  getJwtAccessSecret();

  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Required behind Render / Cloudflare / Nginx reverse proxies for real client req.ip & throttling
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(cookieParser());

  const corsOrigins = (process.env.CORS_ORIGINS || 'http://localhost:8081,http://localhost:19006')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Requested-With', 'X-Client-Platform'],
  });

  app.setGlobalPrefix('api/v1');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  const port = Number(process.env.PORT || 3001);
  await app.listen(port, '0.0.0.0');
  logger.log(`Kora POS BFF running on http://0.0.0.0:${port}/api/v1`);
}

bootstrap();
