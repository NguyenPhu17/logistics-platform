import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient, UserRole } from '@prisma/client';
import { AuthUser } from '../src/auth';
import { InventoryService } from '../src/inventory/inventory.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { RealtimeService } from '../src/realtime';
import { RedisService } from '../src/redis/redis.service';

function makeFutureDate(daysFromToday: number): string {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  return d.toISOString().slice(0, 10);
}

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  await prisma.$connect();

  const redisStub = {
    getClient: () => ({
      get: async () => null,
      set: async () => 'OK',
      pipeline: () => ({
        incr() {
          return this;
        },
        expire() {
          return this;
        },
        exec: async () => [],
      }),
    }),
  } as unknown as RedisService;

  const configService = new ConfigService();
  const realtimeService = new RealtimeService();
  const service = new InventoryService(
    prisma as unknown as PrismaService,
    redisStub,
    realtimeService,
    configService,
  );

  const runTag = randomUUID().slice(0, 8).toUpperCase();
  let branchId: string | undefined;
  let productId: string | undefined;
  let userId: string | undefined;

  try {
    const branch = await prisma.branch.create({
      data: {
        code: `TEST-${runTag}`,
        name: `Concurrency Test Branch ${runTag}`,
        address: 'Test Address',
      },
    });
    branchId = branch.id;

    const product = await prisma.product.create({
      data: {
        sku: `TEST-SKU-${runTag}`,
        name: `Concurrency Test Product ${runTag}`,
        unit: 'hộp',
        minStockThreshold: 5,
      },
    });
    productId = product.id;

    const user = await prisma.user.create({
      data: {
        email: `concurrency.${runTag.toLowerCase()}@test.local`,
        passwordHash: 'not-used-for-login',
        fullName: 'Concurrency Tester',
        role: UserRole.WAREHOUSE_MANAGER,
        branchId: branch.id,
      },
    });
    userId = user.id;

    const actor: AuthUser = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      branchId: branch.id,
      branch: { id: branch.id, code: branch.code, name: branch.name },
    };

    const singleBatchImport = await service.importStock(
      {
        branchId: branch.id,
        productId: product.id,
        batchNumber: `CONC-SINGLE-${runTag}`,
        quantity: 10,
        expiredAt: makeFutureDate(60),
        note: 'Concurrency test seed single batch',
      },
      actor,
    );

    const singleBatchId = singleBatchImport.batch.id;
    const singleRequests = Array.from({ length: 20 }, (_, i) =>
      service.exportStock(
        {
          branchId: branch.id,
          batchId: singleBatchId,
          quantity: 3,
          note: `Concurrent single export #${i + 1}`,
        },
        actor,
      ),
    );

    const singleResults = await Promise.allSettled(singleRequests);
    const singleSucceeded = singleResults.filter((r) => r.status === 'fulfilled');
    const singleFailed = singleResults.filter((r) => r.status === 'rejected');

    assert.equal(singleSucceeded.length, 3, `Expected 3 succeeded exports, got ${singleSucceeded.length}`);
    assert.equal(singleFailed.length, 17, `Expected 17 rejected exports, got ${singleFailed.length}`);
    for (const failure of singleFailed) {
      assert.ok(
        failure.status === 'rejected' && failure.reason instanceof ConflictException,
        `Expected ConflictException, got: ${String(failure.status === 'rejected' ? failure.reason : '')}`,
      );
    }

    const singleBatchAfter = await prisma.productBatch.findUniqueOrThrow({
      where: { id: singleBatchId },
    });
    const singleLedgerSum = await prisma.stockMovement.aggregate({
      where: { batchId: singleBatchId },
      _sum: { quantityDelta: true },
    });
    assert.equal(singleBatchAfter.quantityOnHand, 1);
    assert.equal(singleBatchAfter.quantityOnHand, singleLedgerSum._sum.quantityDelta);

    const fefoEarlyImport = await service.importStock(
      {
        branchId: branch.id,
        productId: product.id,
        batchNumber: `CONC-FEFO-A-${runTag}`,
        quantity: 5,
        expiredAt: makeFutureDate(10),
        note: 'FEFO early batch',
      },
      actor,
    );
    const fefoLateImport = await service.importStock(
      {
        branchId: branch.id,
        productId: product.id,
        batchNumber: `CONC-FEFO-B-${runTag}`,
        quantity: 5,
        expiredAt: makeFutureDate(90),
        note: 'FEFO late batch',
      },
      actor,
    );

    // Move single batch out of the way by reserving all remaining 1 unit so FEFO targets only A & B
    await prisma.productBatch.update({
      where: { id: singleBatchId },
      data: { quantityReserved: 1 },
    });

    const fefoRequests = Array.from({ length: 12 }, (_, i) =>
      service.exportStock(
        {
          branchId: branch.id,
          productId: product.id,
          quantity: 3,
          note: `Concurrent FEFO export #${i + 1}`,
        },
        actor,
      ),
    );
    const fefoResults = await Promise.allSettled(fefoRequests);
    const fefoSucceeded = fefoResults.filter((r) => r.status === 'fulfilled');
    const fefoFailed = fefoResults.filter((r) => r.status === 'rejected');

    assert.equal(fefoSucceeded.length, 3, `Expected 3 succeeded FEFO exports, got ${fefoSucceeded.length}`);
    assert.equal(fefoFailed.length, 9, `Expected 9 rejected FEFO exports, got ${fefoFailed.length}`);

    const [earlyAfter, lateAfter, earlyLedger, lateLedger] = await Promise.all([
      prisma.productBatch.findUniqueOrThrow({ where: { id: fefoEarlyImport.batch.id } }),
      prisma.productBatch.findUniqueOrThrow({ where: { id: fefoLateImport.batch.id } }),
      prisma.stockMovement.aggregate({
        where: { batchId: fefoEarlyImport.batch.id },
        _sum: { quantityDelta: true },
      }),
      prisma.stockMovement.aggregate({
        where: { batchId: fefoLateImport.batch.id },
        _sum: { quantityDelta: true },
      }),
    ]);

    assert.equal(earlyAfter.quantityOnHand, 0, 'FEFO early batch must be depleted first');
    assert.equal(lateAfter.quantityOnHand, 1, 'FEFO late batch must have 1 remaining');
    assert.equal(earlyAfter.quantityOnHand, earlyLedger._sum.quantityDelta);
    assert.equal(lateAfter.quantityOnHand, lateLedger._sum.quantityDelta);

    const reservedBatchImport = await service.importStock(
      {
        branchId: branch.id,
        productId: product.id,
        batchNumber: `CONC-RES-${runTag}`,
        quantity: 10,
        expiredAt: makeFutureDate(120),
        note: 'Reserved constraint concurrency test',
      },
      actor,
    );
    await prisma.productBatch.update({
      where: { id: reservedBatchImport.batch.id },
      data: { quantityReserved: 4 },
    });

    const adjustRequests = Array.from({ length: 10 }, (_, i) =>
      service.adjustStock(
        {
          batchId: reservedBatchImport.batch.id,
          quantityDelta: -2,
          note: `Concurrent shrink #${i + 1}`,
        },
        actor,
      ),
    );
    const adjustResults = await Promise.allSettled(adjustRequests);
    assert.equal(adjustResults.filter((r) => r.status === 'fulfilled').length, 3);
    assert.equal(adjustResults.filter((r) => r.status === 'rejected').length, 7);

    const reservedAfter = await prisma.productBatch.findUniqueOrThrow({
      where: { id: reservedBatchImport.batch.id },
    });
    const reservedLedger = await prisma.stockMovement.aggregate({
      where: { batchId: reservedBatchImport.batch.id },
      _sum: { quantityDelta: true },
    });
    assert.equal(reservedAfter.quantityOnHand, 4);
    assert.equal(reservedAfter.quantityOnHand, reservedLedger._sum.quantityDelta);

    const summary = await service.getSummary(
      { page: 1, limit: 10, branchId: branch.id, productId: product.id },
      actor,
    );
    assert.equal(summary.total, 1);
    assert.equal(summary.data[0].totalOnHand, 6);
    assert.equal(summary.data[0].totalReserved, 5);
    assert.equal(summary.data[0].totalAvailable, 1);

    console.log('PASS: All PostgreSQL concurrency assertions passed.');
    console.log('  - Single batch (20 x qty=3 on stock=10): 3 succeeded, 17 ConflictException, final=1, ledger=1');
    console.log('  - FEFO multi-batch (12 x qty=3 on A=5 + B=5): 3 succeeded, 9 ConflictException, A=0, B=1, ledger exact');
    console.log('  - Reserved guard adjust (10 x delta=-2 on onHand=10, reserved=4): 3 succeeded, 7 ConflictException, final=4');
    console.log('  - View v_branch_product_inventory: onHand=6, reserved=5, available=1');
  } finally {
    if (branchId) {
      await prisma.stockMovement.deleteMany({ where: { branchId } });
      await prisma.productBatch.deleteMany({ where: { branchId } });
    }
    if (userId) {
      await prisma.user.deleteMany({ where: { id: userId } });
    }
    if (productId) {
      await prisma.product.deleteMany({ where: { id: productId } });
    }
    if (branchId) {
      await prisma.branch.deleteMany({ where: { id: branchId } });
    }
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error('FAIL:', error);
  process.exit(1);
});
