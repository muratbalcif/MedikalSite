-- Sales channels per product: POS on by default, web store off until published.
-- Additive only: three new columns, no existing value is changed.

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "posEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "publishedAt" TIMESTAMP(3),
ADD COLUMN     "webEnabled" BOOLEAN NOT NULL DEFAULT false;

-- Products that are already in the shop stay in the shop. Only supplier drafts
-- that nobody approved yet start as web drafts.
UPDATE "products" AS p
SET "webEnabled" = true, "publishedAt" = p."createdAt"
WHERE p."active"
   OR NOT EXISTS (
     SELECT 1 FROM "external_product_imports" e
     WHERE e."importedProductId" = p."id" AND e."approvedAt" IS NULL
   );
