-- Candidate products from outside catalog files. Additive only: one new table.

-- CreateEnum
CREATE TYPE "ExternalProductImportStatus" AS ENUM ('PENDING', 'IMPORTED', 'DUPLICATE', 'FAILED');

-- CreateTable
CREATE TABLE "external_product_imports" (
    "id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "sourceProductId" TEXT,
    "name" TEXT NOT NULL,
    "brand" TEXT,
    "category" TEXT,
    "sku" TEXT,
    "barcode" TEXT,
    "vatRate" DECIMAL(5,2),
    "referencePrice" DECIMAL(12,2),
    "rawData" JSONB NOT NULL,
    "importStatus" "ExternalProductImportStatus" NOT NULL DEFAULT 'PENDING',
    "statusReason" TEXT,
    "importedProductId" UUID,
    "importedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "external_product_imports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "external_product_imports_importStatus_createdAt_idx" ON "external_product_imports"("importStatus", "createdAt");

-- CreateIndex
CREATE INDEX "external_product_imports_importedProductId_idx" ON "external_product_imports"("importedProductId");

-- CreateIndex
CREATE UNIQUE INDEX "external_product_imports_source_sourceKey_key" ON "external_product_imports"("source", "sourceKey");

-- AddForeignKey
ALTER TABLE "external_product_imports" ADD CONSTRAINT "external_product_imports_importedProductId_fkey" FOREIGN KEY ("importedProductId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
