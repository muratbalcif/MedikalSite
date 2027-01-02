-- Additive only: existing images keep NULL, and NULLs never collide.

-- AlterTable
ALTER TABLE "product_images" ADD COLUMN     "contentHash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "product_images_productId_contentHash_key" ON "product_images"("productId", "contentHash");
