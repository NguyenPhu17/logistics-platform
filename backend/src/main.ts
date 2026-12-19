import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);
  const logger = new Logger('Bootstrap');

  app.setGlobalPrefix('api/v1');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());

  const corsOrigin = configService.get<string>('CORS_ORIGIN');
  const origin = corsOrigin
    ? corsOrigin
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    : false;

  app.enableCors({
    origin,
    credentials: true,
  });

  app.enableShutdownHooks();

  const port = Number(configService.get<string>('PORT', '3000'));
  await app.listen(port);
  logger.log(`Server listening on http://localhost:${port}/api/v1`);
}

void bootstrap();
