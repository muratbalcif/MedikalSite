-- Warehouses, transfers and stock counts.
-- Adds only: no row is deleted and no quantity changes. All existing stock goes
-- to the default warehouse through the column default.

-- CreateEnum
CREATE TYPE "StockTransferStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "StockCountStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "InventoryTransactionType" ADD VALUE 'PURCHASE_IN';
ALTER TYPE "InventoryTransactionType" ADD VALUE 'TRANSFER_IN';
ALTER TYPE "InventoryTransactionType" ADD VALUE 'TRANSFER_OUT';
ALTER TYPE "InventoryTransactionType" ADD VALUE 'STOCK_COUNT_INCREASE';
ALTER TYPE "InventoryTransactionType" ADD VALUE 'STOCK_COUNT_DECREASE';

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'STOCK_CRITICAL';

-- DropIndex
DROP INDEX "inventories_productId_key";

-- AlterTable
ALTER TABLE "inventories" ADD COLUMN     "maximumQuantity" INTEGER,
ADD COLUMN     "warehouseId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';

-- AlterTable
ALTER TABLE "inventory_transactions" ADD COLUMN     "documentNumber" TEXT,
ADD COLUMN     "unitCost" DECIMAL(12,2);

-- AlterTable
ALTER TABLE "pos_registers" ADD COLUMN     "warehouseId" UUID;

-- AlterTable
ALTER TABLE "pos_sales" ADD COLUMN     "warehouseId" UUID;

-- AlterTable
ALTER TABLE "pos_return_items" ADD COLUMN     "restocked" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "warehouses" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "address" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouse_users" (
    "warehouseId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "warehouse_users_pkey" PRIMARY KEY ("warehouseId","userId")
);

-- CreateTable
CREATE TABLE "stock_transfers" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "sourceWarehouseId" UUID NOT NULL,
    "targetWarehouseId" UUID NOT NULL,
    "status" "StockTransferStatus" NOT NULL DEFAULT 'DRAFT',
    "description" TEXT,
    "createdById" UUID NOT NULL,
    "approvedById" UUID,
    "completedById" UUID,
    "cancelledById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfer_items" (
    "id" UUID NOT NULL,
    "transferId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "stock_transfer_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_counts" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "warehouseId" UUID NOT NULL,
    "status" "StockCountStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "description" TEXT,
    "createdById" UUID NOT NULL,
    "completedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_counts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_count_items" (
    "id" UUID NOT NULL,
    "countId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "systemQuantity" INTEGER NOT NULL,
    "countedQuantity" INTEGER,
    "difference" INTEGER,
    "countedAt" TIMESTAMP(3),

    CONSTRAINT "stock_count_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_code_key" ON "warehouses"("code");

-- CreateIndex
CREATE INDEX "warehouses_isActive_idx" ON "warehouses"("isActive");

-- CreateIndex
CREATE INDEX "warehouse_users_userId_idx" ON "warehouse_users"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfers_number_key" ON "stock_transfers"("number");

-- CreateIndex
CREATE INDEX "stock_transfers_sourceWarehouseId_idx" ON "stock_transfers"("sourceWarehouseId");

-- CreateIndex
CREATE INDEX "stock_transfers_targetWarehouseId_idx" ON "stock_transfers"("targetWarehouseId");

-- CreateIndex
CREATE INDEX "stock_transfers_status_idx" ON "stock_transfers"("status");

-- CreateIndex
CREATE INDEX "stock_transfers_createdAt_idx" ON "stock_transfers"("createdAt");

-- CreateIndex
CREATE INDEX "stock_transfer_items_productId_idx" ON "stock_transfer_items"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfer_items_transferId_productId_key" ON "stock_transfer_items"("transferId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_counts_number_key" ON "stock_counts"("number");

-- CreateIndex
CREATE INDEX "stock_counts_warehouseId_idx" ON "stock_counts"("warehouseId");

-- CreateIndex
CREATE INDEX "stock_counts_status_idx" ON "stock_counts"("status");

-- CreateIndex
CREATE INDEX "stock_counts_createdAt_idx" ON "stock_counts"("createdAt");

-- CreateIndex
CREATE INDEX "stock_count_items_productId_idx" ON "stock_count_items"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_count_items_countId_productId_key" ON "stock_count_items"("countId", "productId");

-- CreateIndex
CREATE INDEX "inventories_warehouseId_idx" ON "inventories"("warehouseId");

-- CreateIndex
CREATE UNIQUE INDEX "inventories_productId_warehouseId_key" ON "inventories"("productId", "warehouseId");

-- The warehouse that holds all stock recorded so far.
INSERT INTO "warehouses" ("id", "name", "code", "isDefault", "isActive", "updatedAt")
VALUES ('00000000-0000-4000-8000-000000000001', 'Ana Depo', 'ANA', true, true, CURRENT_TIMESTAMP);

-- One default warehouse.
CREATE UNIQUE INDEX "warehouses_one_default" ON "warehouses" ("isDefault") WHERE "isDefault";

-- One open count per warehouse, so a difference is not applied twice.
CREATE UNIQUE INDEX "stock_counts_one_open" ON "stock_counts" ("warehouseId") WHERE "status" = 'IN_PROGRESS';

-- A repeated request writes no second movement.
CREATE UNIQUE INDEX "inventory_transactions_stock_document_unique"
ON "inventory_transactions" ("inventoryId", "type", "referenceId")
WHERE "referenceType" IN ('STOCK_ENTRY', 'STOCK_TRANSFER', 'STOCK_COUNT');

-- NOT VALID: new writes are checked, old rows cannot stop the migration.
ALTER TABLE "inventories" ADD CONSTRAINT "inventories_quantity_check"
  CHECK ("quantity" >= 0 AND "reservedQuantity" >= 0 AND "reservedQuantity" <= "quantity") NOT VALID;
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_warehouses_check"
  CHECK ("sourceWarehouseId" <> "targetWarehouseId");
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_quantity_check"
  CHECK ("quantity" > 0);

-- New permissions, so no seed run is needed.
INSERT INTO "admin_permissions" ("id", "code", "description", "updatedAt")
SELECT gen_random_uuid(), code, code, CURRENT_TIMESTAMP
FROM unnest(ARRAY['stock.adjust', 'stock.transfer', 'stock.count', 'stock.report', 'warehouse.manage']) AS code
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "admin_role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "admin_roles" r
JOIN "admin_permissions" p
  ON p."code" IN ('stock.adjust', 'stock.transfer', 'stock.count', 'stock.report')
  OR (p."code" = 'warehouse.manage' AND r."code" = 'SUPER_ADMIN')
WHERE r."code" IN ('SUPER_ADMIN', 'STOCK_MANAGER')
ON CONFLICT DO NOTHING;

-- AddForeignKey
ALTER TABLE "warehouse_users" ADD CONSTRAINT "warehouse_users_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouse_users" ADD CONSTRAINT "warehouse_users_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventories" ADD CONSTRAINT "inventories_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_sourceWarehouseId_fkey" FOREIGN KEY ("sourceWarehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_targetWarehouseId_fkey" FOREIGN KEY ("targetWarehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "stock_transfers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_count_items" ADD CONSTRAINT "stock_count_items_countId_fkey" FOREIGN KEY ("countId") REFERENCES "stock_counts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_count_items" ADD CONSTRAINT "stock_count_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_registers" ADD CONSTRAINT "pos_registers_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_sales" ADD CONSTRAINT "pos_sales_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

