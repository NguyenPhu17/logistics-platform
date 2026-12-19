import { Module } from '@nestjs/common';
import { BatchesController } from './batches.controller';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';

@Module({
  controllers: [InventoryController, BatchesController],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
