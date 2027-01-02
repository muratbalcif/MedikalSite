-- CreateEnum
CREATE TYPE "PurchaseType" AS ENUM ('PURCHASE', 'RETURN');

-- CreateEnum
CREATE TYPE "PurchaseStatus" AS ENUM ('DRAFT', 'APPROVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SupplierPaymentMethod" AS ENUM ('CASH', 'HAVALE', 'EFT', 'CREDIT_CARD', 'OTHER');

-- CreateEnum
CREATE TYPE "SupplierTransactionType" AS ENUM ('PURCHASE', 'PAYMENT', 'RETURN', 'DEBIT_ADJUSTMENT', 'CREDIT_ADJUSTMENT');

-- AlterEnum
ALTER TYPE "InventoryTransactionType" ADD VALUE 'PURCHASE_RETURN';

-- AlterTable
ALTER TABLE "inventory_transactions" ALTER COLUMN "unitCost" SET DATA TYPE DECIMAL(14,4);

-- CreateTable
CREATE TABLE "product_costs" (
    "productId" UUID NOT NULL,
    "averageCost" DECIMAL(14,4) NOT NULL,
    "lastCost" DECIMAL(14,4) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_costs_pkey" PRIMARY KEY ("productId")
);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "contactName" TEXT,
    "taxOffice" TEXT,
    "taxNumber" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_invoices" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "type" "PurchaseType" NOT NULL DEFAULT 'PURCHASE',
    "status" "PurchaseStatus" NOT NULL DEFAULT 'DRAFT',
    "supplierId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "originalId" UUID,
    "invoiceNumber" TEXT,
    "invoiceDate" DATE NOT NULL,
    "dueDate" DATE,
    "description" TEXT,
    "returnReason" TEXT,
    "subtotal" DECIMAL(14,2) NOT NULL,
    "discountTotal" DECIMAL(14,2) NOT NULL,
    "taxTotal" DECIMAL(14,2) NOT NULL,
    "grandTotal" DECIMAL(14,2) NOT NULL,
    "requestId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "cancelledById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_items" (
    "id" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "originalItemId" UUID,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(14,4) NOT NULL,
    "discountRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "taxRate" DECIMAL(5,2) NOT NULL,
    "subtotal" DECIMAL(14,2) NOT NULL,
    "discountAmount" DECIMAL(14,2) NOT NULL,
    "taxAmount" DECIMAL(14,2) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "unitCost" DECIMAL(14,4) NOT NULL,

    CONSTRAINT "purchase_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_payments" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "supplierId" UUID NOT NULL,
    "invoiceId" UUID,
    "paymentDate" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" "SupplierPaymentMethod" NOT NULL,
    "description" TEXT,
    "requestId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversedById" UUID,
    "reversedAt" TIMESTAMP(3),
    "reverseReason" TEXT,

    CONSTRAINT "supplier_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_transactions" (
    "id" UUID NOT NULL,
    "sequence" SERIAL NOT NULL,
    "supplierId" UUID NOT NULL,
    "type" "SupplierTransactionType" NOT NULL,
    "date" DATE NOT NULL,
    "debit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "description" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "documentId" UUID,
    "reversalOfId" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_number_key" ON "suppliers"("number");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_taxNumber_key" ON "suppliers"("taxNumber");

-- CreateIndex
CREATE INDEX "suppliers_name_idx" ON "suppliers"("name");

-- CreateIndex
CREATE INDEX "suppliers_isActive_idx" ON "suppliers"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_invoices_number_key" ON "purchase_invoices"("number");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_invoices_requestId_key" ON "purchase_invoices"("requestId");

-- CreateIndex
CREATE INDEX "purchase_invoices_supplierId_idx" ON "purchase_invoices"("supplierId");

-- CreateIndex
CREATE INDEX "purchase_invoices_warehouseId_idx" ON "purchase_invoices"("warehouseId");

-- CreateIndex
CREATE INDEX "purchase_invoices_originalId_idx" ON "purchase_invoices"("originalId");

-- CreateIndex
CREATE INDEX "purchase_invoices_status_type_idx" ON "purchase_invoices"("status", "type");

-- CreateIndex
CREATE INDEX "purchase_invoices_invoiceDate_idx" ON "purchase_invoices"("invoiceDate");

-- CreateIndex
CREATE INDEX "purchase_invoices_dueDate_idx" ON "purchase_invoices"("dueDate");

-- CreateIndex
CREATE INDEX "purchase_items_invoiceId_idx" ON "purchase_items"("invoiceId");

-- CreateIndex
CREATE INDEX "purchase_items_productId_idx" ON "purchase_items"("productId");

-- CreateIndex
CREATE INDEX "purchase_items_originalItemId_idx" ON "purchase_items"("originalItemId");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payments_number_key" ON "supplier_payments"("number");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payments_requestId_key" ON "supplier_payments"("requestId");

-- CreateIndex
CREATE INDEX "supplier_payments_supplierId_idx" ON "supplier_payments"("supplierId");

-- CreateIndex
CREATE INDEX "supplier_payments_invoiceId_idx" ON "supplier_payments"("invoiceId");

-- CreateIndex
CREATE INDEX "supplier_payments_paymentDate_idx" ON "supplier_payments"("paymentDate");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_transactions_sequence_key" ON "supplier_transactions"("sequence");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_transactions_reference_key" ON "supplier_transactions"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_transactions_reversalOfId_key" ON "supplier_transactions"("reversalOfId");

-- CreateIndex
CREATE INDEX "supplier_transactions_supplierId_date_idx" ON "supplier_transactions"("supplierId", "date");

-- CreateIndex
CREATE INDEX "supplier_transactions_documentId_idx" ON "supplier_transactions"("documentId");

-- AddForeignKey
ALTER TABLE "product_costs" ADD CONSTRAINT "product_costs_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_originalId_fkey" FOREIGN KEY ("originalId") REFERENCES "purchase_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "purchase_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_originalItemId_fkey" FOREIGN KEY ("originalItemId") REFERENCES "purchase_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "purchase_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_transactions" ADD CONSTRAINT "supplier_transactions_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_transactions" ADD CONSTRAINT "supplier_transactions_reversalOfId_fkey" FOREIGN KEY ("reversalOfId") REFERENCES "supplier_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The supplier's number is unique while the document counts.
CREATE UNIQUE INDEX "purchase_invoices_supplier_number_unique"
ON "purchase_invoices" ("supplierId", "type", upper("invoiceNumber"))
WHERE "status" <> 'CANCELLED';

-- A document line moves the stock once, and once back when it is cancelled.
CREATE UNIQUE INDEX "inventory_transactions_purchase_unique"
ON "inventory_transactions" ("referenceType", "referenceId")
WHERE "referenceType" IN ('PURCHASE_ITEM', 'PURCHASE_CANCEL');

ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_original_check"
  CHECK (("type" = 'RETURN') = ("originalId" IS NOT NULL));
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_amounts_check"
  CHECK ("quantity" > 0 AND "unitPrice" >= 0 AND "discountRate" BETWEEN 0 AND 100
    AND "taxRate" BETWEEN 0 AND 100 AND "total" >= 0);
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_amount_check"
  CHECK ("amount" > 0);
ALTER TABLE "supplier_transactions" ADD CONSTRAINT "supplier_transactions_sides_check"
  CHECK ("debit" >= 0 AND "credit" >= 0 AND ("debit" = 0 OR "credit" = 0));

-- The ledger only grows; mistakes get a reversal row.
CREATE FUNCTION "supplier_transactions_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'supplier_transactions rows cannot be changed or deleted';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "supplier_transactions_append_only"
BEFORE UPDATE OR DELETE ON "supplier_transactions"
FOR EACH ROW EXECUTE FUNCTION "supplier_transactions_append_only"();

-- Costs already recorded with stock entries; products without one stay unknown.
INSERT INTO "product_costs" ("productId", "averageCost", "lastCost", "updatedAt")
SELECT t."productId",
  sum(t."quantity" * t."unitCost") / sum(t."quantity"),
  (array_agg(t."unitCost" ORDER BY t."createdAt" DESC))[1],
  CURRENT_TIMESTAMP
FROM "inventory_transactions" t
JOIN "products" p ON p."id" = t."productId"
WHERE t."unitCost" IS NOT NULL AND t."quantity" > 0
  AND t."newQuantity" > t."previousQuantity"
GROUP BY t."productId";

-- New permissions, so no seed run is needed.
INSERT INTO "admin_permissions" ("id", "code", "description", "updatedAt")
SELECT gen_random_uuid(), code, code, CURRENT_TIMESTAMP
FROM unnest(ARRAY[
  'supplier.read', 'supplier.write', 'supplier.payment', 'supplier.report',
  'purchasing.read', 'purchasing.write', 'purchasing.approve',
  'purchasing.cancel', 'purchasing.return'
]) AS code
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "admin_role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "admin_roles" r
JOIN "admin_permissions" p
  ON (r."code" IN ('SUPER_ADMIN', 'ACCOUNTING')
      AND (p."code" LIKE 'supplier.%' OR p."code" LIKE 'purchasing.%'))
  OR (r."code" = 'STOCK_MANAGER'
      AND p."code" IN ('supplier.read', 'purchasing.read', 'purchasing.write'))
ON CONFLICT DO NOTHING;
