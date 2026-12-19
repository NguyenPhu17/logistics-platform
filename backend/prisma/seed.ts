import { PrismaClient, StockMovementType, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

function addDays(base: Date, days: number): Date {
  const result = new Date(
    Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()),
  );
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

async function main() {
  const defaultPassword = process.env.SEED_DEFAULT_PASSWORD?.trim();
  if (!defaultPassword) {
    throw new Error(
      'Missing SEED_DEFAULT_PASSWORD environment variable. Please configure it in backend/.env.',
    );
  }

  const passwordHash = await bcrypt.hash(defaultPassword, 10);
  const today = new Date();

  const branchDefinitions = [
    {
      code: 'WH-HN-01',
      name: 'Kho Tổng Hà Nội',
      address: 'Khu công nghiệp Sài Đồng B, Long Biên, Hà Nội',
      phone: '02438001001',
    },
    {
      code: 'WH-HCM-01',
      name: 'Kho Tổng TP. Hồ Chí Minh',
      address: 'Khu công nghiệp Tân Bình, Tân Phú, TP. Hồ Chí Minh',
      phone: '02838002002',
    },
  ];

  const branchMap = new Map<string, string>();
  for (const branch of branchDefinitions) {
    const saved = await prisma.branch.upsert({
      where: { code: branch.code },
      update: {
        name: branch.name,
        address: branch.address,
        phone: branch.phone,
        isActive: true,
      },
      create: branch,
    });
    branchMap.set(saved.code, saved.id);
  }

  const hnBranchId = branchMap.get('WH-HN-01')!;
  const hcmBranchId = branchMap.get('WH-HCM-01')!;

  const userDefinitions: Array<{
    email: string;
    fullName: string;
    role: UserRole;
    branchId: string | null;
  }> = [
    {
      email: 'admin@logistics.local',
      fullName: 'Quản trị hệ thống',
      role: UserRole.ADMIN,
      branchId: null,
    },
    {
      email: 'manager.hn@logistics.local',
      fullName: 'Nguyễn Minh Quân (Quản lý kho HN)',
      role: UserRole.WAREHOUSE_MANAGER,
      branchId: hnBranchId,
    },
    {
      email: 'dispatcher.hn@logistics.local',
      fullName: 'Trần Thu Hà (Điều phối HN)',
      role: UserRole.DISPATCHER,
      branchId: hnBranchId,
    },
    {
      email: 'manager.hcm@logistics.local',
      fullName: 'Lê Hoàng Nam (Quản lý kho HCM)',
      role: UserRole.WAREHOUSE_MANAGER,
      branchId: hcmBranchId,
    },
    {
      email: 'dispatcher.hcm@logistics.local',
      fullName: 'Phạm Ngọc Anh (Điều phối HCM)',
      role: UserRole.DISPATCHER,
      branchId: hcmBranchId,
    },
  ];

  const userMap = new Map<string, string>();
  for (const user of userDefinitions) {
    const saved = await prisma.user.upsert({
      where: { email: user.email },
      update: {
        fullName: user.fullName,
        role: user.role,
        branchId: user.branchId,
        passwordHash,
        isActive: true,
      },
      create: {
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        branchId: user.branchId,
        passwordHash,
      },
    });
    userMap.set(saved.email, saved.id);
  }

  const hnManagerId = userMap.get('manager.hn@logistics.local')!;
  const hcmManagerId = userMap.get('manager.hcm@logistics.local')!;

  const productDefinitions = [
    {
      sku: 'SKU-MILK-001',
      name: 'Sữa tươi tiệt trùng 1L (Thùng 12 hộp)',
      description: 'Sữa tươi nguyên chất đóng hộp tiệt trùng',
      unit: 'thùng',
      minStockThreshold: 20,
    },
    {
      sku: 'SKU-WATER-001',
      name: 'Nước khoáng tinh khiết 500ml (Thùng 24 chai)',
      description: 'Nước khoáng thiên nhiên đóng chai PET',
      unit: 'thùng',
      minStockThreshold: 30,
    },
    {
      sku: 'SKU-RICE-001',
      name: 'Gạo ST25 thượng hạng 5kg',
      description: 'Gạo thơm đặc sản đóng túi hút chân không',
      unit: 'bao',
      minStockThreshold: 25,
    },
    {
      sku: 'SKU-OIL-001',
      name: 'Dầu ăn thực vật 2L',
      description: 'Dầu ăn tinh luyện không cholesterol',
      unit: 'chai',
      minStockThreshold: 40,
    },
    {
      sku: 'SKU-NOODLE-001',
      name: 'Mì gói ăn liền (Thùng 30 gói)',
      description: 'Mì ăn liền hương vị chua cay',
      unit: 'thùng',
      minStockThreshold: 50,
    },
    {
      sku: 'SKU-COFFEE-001',
      name: 'Cà phê rang xay 500g',
      description: 'Cà phê Arabica và Robusta phối trộn',
      unit: 'gói',
      minStockThreshold: 30,
    },
    {
      sku: 'SKU-MASK-001',
      name: 'Khẩu trang y tế 4 lớp (Hộp 50 cái)',
      description: 'Khẩu trang kháng khuẩn dùng một lần',
      unit: 'hộp',
      minStockThreshold: 60,
    },
    {
      sku: 'SKU-SOAP-001',
      name: 'Dung dịch sát khuẩn tay 500ml',
      description: 'Dung dịch rửa tay nhanh có vòi nhấn',
      unit: 'chai',
      minStockThreshold: 35,
    },
  ];

  const productMap = new Map<string, string>();
  for (const product of productDefinitions) {
    const saved = await prisma.product.upsert({
      where: { sku: product.sku },
      update: {
        name: product.name,
        description: product.description,
        unit: product.unit,
        minStockThreshold: product.minStockThreshold,
        isActive: true,
      },
      create: product,
    });
    productMap.set(saved.sku, saved.id);
  }

  const batchDefinitions = [
    {
      branchCode: 'WH-HN-01',
      sku: 'SKU-MILK-001',
      batchNumber: 'LOT-HN-MILK-001',
      manufacturedOffsetDays: -168,
      expiredOffsetDays: 12,
      quantity: 25,
      createdBy: hnManagerId,
      note: 'Nhập kho ban đầu (lô sắp hết hạn)',
    },
    {
      branchCode: 'WH-HN-01',
      sku: 'SKU-MILK-001',
      batchNumber: 'LOT-HN-MILK-002',
      manufacturedOffsetDays: -30,
      expiredOffsetDays: 180,
      quantity: 80,
      createdBy: hnManagerId,
      note: 'Nhập kho ban đầu',
    },
    {
      branchCode: 'WH-HN-01',
      sku: 'SKU-WATER-001',
      batchNumber: 'LOT-HN-WATER-001',
      manufacturedOffsetDays: -15,
      expiredOffsetDays: 365,
      quantity: 120,
      createdBy: hnManagerId,
      note: 'Nhập kho ban đầu',
    },
    {
      branchCode: 'WH-HN-01',
      sku: 'SKU-RICE-001',
      batchNumber: 'LOT-HN-RICE-001',
      manufacturedOffsetDays: -40,
      expiredOffsetDays: 240,
      quantity: 15,
      createdBy: hnManagerId,
      note: 'Nhập kho ban đầu (tồn dưới ngưỡng tối thiểu)',
    },
    {
      branchCode: 'WH-HN-01',
      sku: 'SKU-OIL-001',
      batchNumber: 'LOT-HN-OIL-001',
      manufacturedOffsetDays: -340,
      expiredOffsetDays: 25,
      quantity: 60,
      createdBy: hnManagerId,
      note: 'Nhập kho ban đầu (lô sắp hết hạn)',
    },
    {
      branchCode: 'WH-HN-01',
      sku: 'SKU-OIL-001',
      batchNumber: 'LOT-HN-OIL-002',
      manufacturedOffsetDays: -20,
      expiredOffsetDays: 300,
      quantity: 90,
      createdBy: hnManagerId,
      note: 'Nhập kho ban đầu',
    },
    {
      branchCode: 'WH-HN-01',
      sku: 'SKU-NOODLE-001',
      batchNumber: 'LOT-HN-NOODLE-001',
      manufacturedOffsetDays: -30,
      expiredOffsetDays: 150,
      quantity: 100,
      createdBy: hnManagerId,
      note: 'Nhập kho ban đầu',
    },
    {
      branchCode: 'WH-HN-01',
      sku: 'SKU-COFFEE-001',
      batchNumber: 'LOT-HN-COFFEE-001',
      manufacturedOffsetDays: -25,
      expiredOffsetDays: 210,
      quantity: 45,
      createdBy: hnManagerId,
      note: 'Nhập kho ban đầu',
    },
    {
      branchCode: 'WH-HCM-01',
      sku: 'SKU-MILK-001',
      batchNumber: 'LOT-HCM-MILK-001',
      manufacturedOffsetDays: -165,
      expiredOffsetDays: 15,
      quantity: 18,
      createdBy: hcmManagerId,
      note: 'Nhập kho ban đầu (sắp hết hạn, dưới ngưỡng tối thiểu)',
    },
    {
      branchCode: 'WH-HCM-01',
      sku: 'SKU-WATER-001',
      batchNumber: 'LOT-HCM-WATER-001',
      manufacturedOffsetDays: -10,
      expiredOffsetDays: 365,
      quantity: 95,
      createdBy: hcmManagerId,
      note: 'Nhập kho ban đầu',
    },
    {
      branchCode: 'WH-HCM-01',
      sku: 'SKU-NOODLE-001',
      batchNumber: 'LOT-HCM-NOODLE-001',
      manufacturedOffsetDays: -160,
      expiredOffsetDays: 20,
      quantity: 40,
      createdBy: hcmManagerId,
      note: 'Nhập kho ban đầu (lô sắp hết hạn)',
    },
    {
      branchCode: 'WH-HCM-01',
      sku: 'SKU-NOODLE-001',
      batchNumber: 'LOT-HCM-NOODLE-002',
      manufacturedOffsetDays: -15,
      expiredOffsetDays: 200,
      quantity: 110,
      createdBy: hcmManagerId,
      note: 'Nhập kho ban đầu',
    },
    {
      branchCode: 'WH-HCM-01',
      sku: 'SKU-MASK-001',
      batchNumber: 'LOT-HCM-MASK-001',
      manufacturedOffsetDays: -60,
      expiredOffsetDays: 540,
      quantity: 150,
      createdBy: hcmManagerId,
      note: 'Nhập kho ban đầu',
    },
    {
      branchCode: 'WH-HCM-01',
      sku: 'SKU-SOAP-001',
      batchNumber: 'LOT-HCM-SOAP-001',
      manufacturedOffsetDays: -30,
      expiredOffsetDays: 270,
      quantity: 25,
      createdBy: hcmManagerId,
      note: 'Nhập kho ban đầu (tồn dưới ngưỡng tối thiểu)',
    },
  ];

  let createdBatchesCount = 0;
  for (const item of batchDefinitions) {
    const branchId = branchMap.get(item.branchCode)!;
    const productId = productMap.get(item.sku)!;

    await prisma.$transaction(async (tx) => {
      const existing = await tx.productBatch.findUnique({
        where: {
          branchId_productId_batchNumber: {
            branchId,
            productId,
            batchNumber: item.batchNumber,
          },
        },
      });

      if (existing) {
        return;
      }

      const batch = await tx.productBatch.create({
        data: {
          branchId,
          productId,
          batchNumber: item.batchNumber,
          manufacturedAt: addDays(today, item.manufacturedOffsetDays),
          expiredAt: addDays(today, item.expiredOffsetDays),
          initialQuantity: item.quantity,
          quantityOnHand: item.quantity,
          quantityReserved: 0,
        },
      });

      await tx.stockMovement.create({
        data: {
          branchId,
          productId,
          batchId: batch.id,
          type: StockMovementType.IMPORT,
          quantityDelta: item.quantity,
          balanceBefore: 0,
          balanceAfter: item.quantity,
          referenceType: 'MANUAL',
          note: item.note,
          createdBy: item.createdBy,
        },
      });

      createdBatchesCount += 1;
    });
  }

  console.log(
    `Seed completed: ${branchDefinitions.length} branches, ${userDefinitions.length} users, ${productDefinitions.length} products, ${createdBatchesCount} new batches created (${batchDefinitions.length} total configured).`,
  );
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
