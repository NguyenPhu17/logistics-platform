import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { AuthModule, JwtAuthGuard } from './auth';
import { BranchesModule } from './branches/branches.module';
import { DeliveryOrdersModule } from './delivery-orders/delivery-orders.module';
import { HealthModule } from './health/health.module';
import { InventoryModule } from './inventory/inventory.module';
import { MetricsModule } from './metrics';
import { PrismaModule } from './prisma/prisma.module';
import { ProductsModule } from './products/products.module';
import { RabbitMqModule } from './rabbitmq/rabbitmq.module';
import { RealtimeModule } from './realtime';
import { RedisModule } from './redis/redis.module';
import { ReportsModule } from './reports/reports.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
    }),
    PrismaModule,
    RedisModule,
    RabbitMqModule,
    AuthModule,
    RealtimeModule,
    UsersModule,
    BranchesModule,
    ProductsModule,
    InventoryModule,
    DeliveryOrdersModule,
    ReportsModule,
    HealthModule,
    MetricsModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
})
export class AppModule {}
