-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('ADMIN', 'WAREHOUSE_MANAGER', 'DISPATCHER');

-- CreateEnum
CREATE TYPE "stock_movement_type" AS ENUM ('IMPORT', 'EXPORT', 'RETURN', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "delivery_status" AS ENUM ('PENDING', 'PICKING', 'SHIPPING', 'DELIVERED', 'FAILED');

-- CreateEnum
CREATE TYPE "report_type" AS ENUM ('INVENTORY_SUMMARY', 'STOCK_MOVEMENTS', 'DELIVERY_ORDERS', 'EXPIRING_BATCHES');

-- CreateEnum
CREATE TYPE "report_format" AS ENUM ('XLSX', 'PDF');

-- CreateEnum
CREATE TYPE "report_status" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "branches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "address" TEXT NOT NULL,
    "phone" VARCHAR(20),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" VARCHAR(255) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "full_name" VARCHAR(150) NOT NULL,
    "role" "user_role" NOT NULL,
    "branch_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "sku" VARCHAR(64) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "unit" VARCHAR(32) NOT NULL,
    "min_stock_threshold" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_batches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "batch_number" VARCHAR(64) NOT NULL,
    "imported_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "manufactured_at" DATE,
    "expired_at" DATE NOT NULL,
    "initial_quantity" INTEGER NOT NULL,
    "quantity_on_hand" INTEGER NOT NULL,
    "quantity_reserved" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "type" "stock_movement_type" NOT NULL,
    "quantity_delta" INTEGER NOT NULL,
    "balance_before" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "reference_type" VARCHAR(32),
    "reference_id" UUID,
    "note" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_code" VARCHAR(32) NOT NULL,
    "branch_id" UUID NOT NULL,
    "status" "delivery_status" NOT NULL DEFAULT 'PENDING',
    "recipient_name" VARCHAR(150) NOT NULL,
    "recipient_phone" VARCHAR(20) NOT NULL,
    "delivery_address" TEXT NOT NULL,
    "note" TEXT,
    "assigned_to" UUID,
    "created_by" UUID NOT NULL,
    "failed_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_order_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "delivery_order_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "delivery_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_status_histories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "delivery_order_id" UUID NOT NULL,
    "from_status" "delivery_status",
    "to_status" "delivery_status" NOT NULL,
    "changed_by" UUID NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_status_histories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_jobs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "type" "report_type" NOT NULL,
    "format" "report_format" NOT NULL,
    "status" "report_status" NOT NULL DEFAULT 'PENDING',
    "filters" JSONB NOT NULL DEFAULT '{}',
    "file_path" TEXT,
    "file_name" VARCHAR(255),
    "total_rows" INTEGER,
    "error_message" TEXT,
    "requested_by" UUID NOT NULL,
    "started_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "branches_code_key" ON "branches"("code");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_branch_id_role_idx" ON "users"("branch_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "products_sku_key" ON "products"("sku");

-- CreateIndex
CREATE INDEX "product_batches_branch_id_product_id_expired_at_idx" ON "product_batches"("branch_id", "product_id", "expired_at" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "product_batches_branch_id_product_id_batch_number_key" ON "product_batches"("branch_id", "product_id", "batch_number");

-- CreateIndex
CREATE INDEX "stock_movements_branch_id_created_at_idx" ON "stock_movements"("branch_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "stock_movements_batch_id_created_at_idx" ON "stock_movements"("batch_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "stock_movements_reference_type_reference_id_idx" ON "stock_movements"("reference_type", "reference_id");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_orders_order_code_key" ON "delivery_orders"("order_code");

-- CreateIndex
CREATE INDEX "delivery_orders_branch_id_status_created_at_idx" ON "delivery_orders"("branch_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "delivery_orders_assigned_to_status_idx" ON "delivery_orders"("assigned_to", "status");

-- CreateIndex
CREATE INDEX "delivery_order_items_delivery_order_id_idx" ON "delivery_order_items"("delivery_order_id");

-- CreateIndex
CREATE INDEX "delivery_order_items_batch_id_idx" ON "delivery_order_items"("batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_order_items_delivery_order_id_batch_id_key" ON "delivery_order_items"("delivery_order_id", "batch_id");

-- CreateIndex
CREATE INDEX "delivery_status_histories_delivery_order_id_created_at_idx" ON "delivery_status_histories"("delivery_order_id", "created_at" ASC);

-- CreateIndex
CREATE INDEX "report_jobs_requested_by_created_at_idx" ON "report_jobs"("requested_by", "created_at" DESC);

-- CreateIndex
CREATE INDEX "report_jobs_status_idx" ON "report_jobs"("status");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_batches" ADD CONSTRAINT "product_batches_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_batches" ADD CONSTRAINT "product_batches_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "product_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_orders" ADD CONSTRAINT "delivery_orders_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_orders" ADD CONSTRAINT "delivery_orders_assigned_to_fkey" FOREIGN KEY ("assigned_to") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_orders" ADD CONSTRAINT "delivery_orders_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_order_items" ADD CONSTRAINT "delivery_order_items_delivery_order_id_fkey" FOREIGN KEY ("delivery_order_id") REFERENCES "delivery_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_order_items" ADD CONSTRAINT "delivery_order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_order_items" ADD CONSTRAINT "delivery_order_items_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "product_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_status_histories" ADD CONSTRAINT "delivery_status_histories_delivery_order_id_fkey" FOREIGN KEY ("delivery_order_id") REFERENCES "delivery_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_status_histories" ADD CONSTRAINT "delivery_status_histories_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_jobs" ADD CONSTRAINT "report_jobs_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CheckConstraints
ALTER TABLE "products"
  ADD CONSTRAINT "products_min_stock_threshold_check" CHECK ("min_stock_threshold" >= 0);

ALTER TABLE "product_batches"
  ADD CONSTRAINT "product_batches_initial_quantity_check" CHECK ("initial_quantity" > 0),
  ADD CONSTRAINT "product_batches_quantity_on_hand_check" CHECK ("quantity_on_hand" >= 0),
  ADD CONSTRAINT "product_batches_quantity_reserved_check" CHECK ("quantity_reserved" >= 0),
  ADD CONSTRAINT "product_batches_reserved_lte_on_hand_check" CHECK ("quantity_reserved" <= "quantity_on_hand");

ALTER TABLE "stock_movements"
  ADD CONSTRAINT "stock_movements_quantity_delta_check" CHECK ("quantity_delta" <> 0),
  ADD CONSTRAINT "stock_movements_balance_before_check" CHECK ("balance_before" >= 0),
  ADD CONSTRAINT "stock_movements_balance_after_check" CHECK ("balance_after" >= 0);

ALTER TABLE "delivery_order_items"
  ADD CONSTRAINT "delivery_order_items_quantity_check" CHECK ("quantity" > 0);

-- PartialIndex
CREATE INDEX "product_batches_expired_at_in_stock_idx"
  ON "product_batches" ("expired_at")
  WHERE "quantity_on_hand" > 0;

-- CreateView
CREATE VIEW "v_branch_product_inventory" AS
SELECT
  b."branch_id",
  b."product_id",
  SUM(b."quantity_on_hand") AS "total_on_hand",
  SUM(b."quantity_reserved") AS "total_reserved",
  SUM(b."quantity_on_hand" - b."quantity_reserved") AS "total_available",
  MIN(b."expired_at") FILTER (WHERE b."quantity_on_hand" > 0) AS "nearest_expired_at",
  COUNT(*) FILTER (WHERE b."quantity_on_hand" > 0) AS "active_batch_count"
FROM "product_batches" b
GROUP BY b."branch_id", b."product_id";
