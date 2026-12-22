import { Logger, RequestMethod, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { MetricsService } from './metrics';
import { resolveCorsOrigin, SocketIoAdapter } from './realtime';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);
  const metricsService = app.get(MetricsService);
  const logger = new Logger('Bootstrap');

  app.use(metricsService.createHttpMetricsMiddleware());

  app.setGlobalPrefix('api/v1', {
    exclude: [{ path: 'metrics', method: RequestMethod.GET }],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());

  const origin = resolveCorsOrigin(configService.get<string>('CORS_ORIGIN'));

  app.enableCors({
    origin,
    credentials: true,
    exposedHeaders: ['Content-Disposition'],
  });

  app.useWebSocketAdapter(new SocketIoAdapter(app, configService));

  app.enableShutdownHooks();

  const port = Number(configService.get<string>('PORT', '3000'));
  await app.listen(port);
  logger.log(`Server listening on http://localhost:${port}/api/v1`);
}

void bootstrap();
