-- Homepage CMS. Additive only: new tables plus nullable columns; no existing row is overwritten.

-- CreateEnum
CREATE TYPE "HomepageRevisionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- AlterTable
ALTER TABLE "banners" ADD COLUMN     "buttonText" TEXT,
ADD COLUMN     "imageAlt" TEXT,
ADD COLUMN     "name" TEXT;

-- AlterTable
ALTER TABLE "campaigns" ADD COLUMN     "imageUrl" TEXT,
ADD COLUMN     "linkUrl" TEXT,
ADD COLUMN     "title" TEXT;

-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "icon" TEXT;

-- CreateTable
CREATE TABLE "homepages" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "seo" JSONB NOT NULL DEFAULT '{}',
    "settings" JSONB NOT NULL DEFAULT '{}',
    "activeRevisionId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "homepages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "homepage_sections" (
    "id" UUID NOT NULL,
    "homepageId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT,
    "subtitle" TEXT,
    "type" TEXT NOT NULL,
    "config" JSONB NOT NULL DEFAULT '{}',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "showOnDesktop" BOOLEAN NOT NULL DEFAULT true,
    "showOnMobile" BOOLEAN NOT NULL DEFAULT true,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "homepage_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "homepage_revisions" (
    "id" UUID NOT NULL,
    "homepageId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "status" "HomepageRevisionStatus" NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "publishedBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "homepage_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "homepages_slug_key" ON "homepages"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "homepages_activeRevisionId_key" ON "homepages"("activeRevisionId");

-- CreateIndex
CREATE INDEX "homepage_sections_homepageId_sortOrder_idx" ON "homepage_sections"("homepageId", "sortOrder");

-- CreateIndex
CREATE INDEX "homepage_revisions_homepageId_status_idx" ON "homepage_revisions"("homepageId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "homepage_revisions_homepageId_version_key" ON "homepage_revisions"("homepageId", "version");

-- AddForeignKey
ALTER TABLE "homepages" ADD CONSTRAINT "homepages_activeRevisionId_fkey" FOREIGN KEY ("activeRevisionId") REFERENCES "homepage_revisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "homepage_sections" ADD CONSTRAINT "homepage_sections_homepageId_fkey" FOREIGN KEY ("homepageId") REFERENCES "homepages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "homepage_revisions" ADD CONSTRAINT "homepage_revisions_homepageId_fkey" FOREIGN KEY ("homepageId") REFERENCES "homepages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Give the known medical root categories a menu icon (new column, so nothing is overwritten).
UPDATE "categories" AS c SET "icon" = v.icon
FROM (VALUES
  ('ortopedi-hareket-destegi', 'wheelchair'),
  ('hasta-bakim-urunleri', 'bed'),
  ('medikal-cihazlar', 'stethoscope'),
  ('yara-bakim-pansuman', 'bandage'),
  ('medikal-sarf-malzemeleri', 'syringe'),
  ('isitme-cihazlari-aksesuarlar', 'ear'),
  ('solunum-oksijen-cihazlari', 'lungs'),
  ('ilk-yardim-acil-mudahale', 'first-aid'),
  ('hijyen-kisisel-bakim', 'droplet'),
  ('klinik-hastane-ekipmanlari', 'hospital')
) AS v(slug, icon)
WHERE c."slug" = v.slug AND c."icon" IS NULL;
