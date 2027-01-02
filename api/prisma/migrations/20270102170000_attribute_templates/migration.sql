-- Technical attribute templates per category. Additive only: existing products,
-- categories and attributes keep their values.

-- CreateEnum
CREATE TYPE "AttributeType" AS ENUM ('TEXT', 'NUMBER', 'BOOLEAN', 'SELECT', 'MULTI_SELECT');

-- AlterEnum
ALTER TYPE "ImportJobType" ADD VALUE 'ATTRIBUTES';

-- AlterTable
ALTER TABLE "product_attributes" ADD COLUMN     "key" TEXT,
ADD COLUMN     "unit" TEXT;

-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "attributeTemplateId" UUID;

-- CreateTable
CREATE TABLE "attribute_templates" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attribute_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attribute_template_fields" (
    "id" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "AttributeType" NOT NULL DEFAULT 'TEXT',
    "unit" TEXT,
    "options" TEXT[],
    "required" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "attribute_template_fields_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "attribute_templates_name_key" ON "attribute_templates"("name");

-- CreateIndex
CREATE UNIQUE INDEX "attribute_template_fields_templateId_key_key" ON "attribute_template_fields"("templateId", "key");

-- CreateIndex
CREATE INDEX "categories_attributeTemplateId_idx" ON "categories"("attributeTemplateId");

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_attributeTemplateId_fkey" FOREIGN KEY ("attributeTemplateId") REFERENCES "attribute_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attribute_template_fields" ADD CONSTRAINT "attribute_template_fields_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "attribute_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Starter templates. Field definitions only, no product gets a value.
INSERT INTO "attribute_templates" ("id", "name", "description", "updatedAt")
VALUES
  (gen_random_uuid(), 'İşitme Cihazları', 'İşitme cihazı özellikleri', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Oksijen ve Solunum Ürünleri', 'Kanül, maske, hortum, nebulizatör ve solunum aksesuarları', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Medikal Ölçüm Cihazları', 'Tansiyon, ateş, şeker, oksijen ve benzeri ölçüm cihazları', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Hasta Bakım Ürünleri', 'Hasta bezi, yatak koruyucu ve bakım ürünleri', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Ortopedik Ürünler', 'Dizlik, korse, destek ve hareket ürünleri', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Medikal Sarf Malzemeleri', 'Tek kullanımlık ve sarf ürünleri', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Oksijen Cihazları', 'Oksijen konsantratörü, CPAP ve BiPAP cihazları', CURRENT_TIMESTAMP);

INSERT INTO "attribute_template_fields" ("id", "templateId", "key", "name", "type", "unit", "options", "sortOrder")
SELECT gen_random_uuid(), t."id", f."key", f."name", f."type"::"AttributeType", f."unit", f."options"::TEXT[], f."sortOrder"
FROM (
  VALUES
    ('İşitme Cihazları', 'marka', 'Marka', 'TEXT', NULL, '{}', 0),
    ('İşitme Cihazları', 'model', 'Model', 'TEXT', NULL, '{}', 1),
    ('İşitme Cihazları', 'cihaz_tipi', 'Cihaz tipi', 'SELECT', NULL, '{"Kulak arkası","Hoparlörü kulak içinde","Kulak içi","Kanal içi","Tam kanal içi"}', 2),
    ('İşitme Cihazları', 'teknoloji_seviyesi', 'Teknoloji seviyesi', 'TEXT', NULL, '{}', 3),
    ('İşitme Cihazları', 'kanal_sayisi', 'Kanal sayısı', 'NUMBER', NULL, '{}', 4),
    ('İşitme Cihazları', 'sarjli_pilli', 'Şarjlı/pilli', 'SELECT', NULL, '{"Şarjlı","Pilli"}', 5),
    ('İşitme Cihazları', 'pil_tipi', 'Pil tipi', 'SELECT', NULL, '{"10","13","312","675","Dahili şarjlı pil"}', 6),
    ('İşitme Cihazları', 'bluetooth', 'Bluetooth', 'BOOLEAN', NULL, '{}', 7),
    ('İşitme Cihazları', 'ip_koruma_sinifi', 'IP koruma sınıfı', 'TEXT', NULL, '{}', 8),
    ('İşitme Cihazları', 'kulak_uyumu', 'Kulak uyumu', 'SELECT', NULL, '{"Sağ","Sol","Sağ ve sol"}', 9),
    ('İşitme Cihazları', 'garanti_suresi', 'Garanti süresi', 'NUMBER', 'ay', '{}', 10),
    ('İşitme Cihazları', 'renk', 'Renk', 'TEXT', NULL, '{}', 11),
    ('Oksijen ve Solunum Ürünleri', 'urun_tipi', 'Ürün tipi', 'TEXT', NULL, '{}', 0),
    ('Oksijen ve Solunum Ürünleri', 'uzunluk', 'Uzunluk', 'NUMBER', 'cm', '{}', 1),
    ('Oksijen ve Solunum Ürünleri', 'malzeme', 'Malzeme', 'TEXT', NULL, '{}', 2),
    ('Oksijen ve Solunum Ürünleri', 'baglanti_tipi', 'Bağlantı tipi', 'TEXT', NULL, '{}', 3),
    ('Oksijen ve Solunum Ürünleri', 'sterilite', 'Sterilite', 'SELECT', NULL, '{"Steril","Steril değil"}', 4),
    ('Oksijen ve Solunum Ürünleri', 'tek_kullanimlik', 'Tek kullanımlık', 'BOOLEAN', NULL, '{}', 5),
    ('Oksijen ve Solunum Ürünleri', 'hasta_grubu', 'Hasta grubu', 'MULTI_SELECT', NULL, '{"Yetişkin","Çocuk","Bebek","Yenidoğan"}', 6),
    ('Oksijen ve Solunum Ürünleri', 'uyumlu_cihaz', 'Uyumlu cihaz', 'TEXT', NULL, '{}', 7),
    ('Oksijen ve Solunum Ürünleri', 'paket_icerigi', 'Paket içeriği', 'TEXT', NULL, '{}', 8),
    ('Medikal Ölçüm Cihazları', 'cihaz_tipi', 'Cihaz tipi', 'TEXT', NULL, '{}', 0),
    ('Medikal Ölçüm Cihazları', 'kullanim_amaci', 'Kullanım amacı', 'TEXT', NULL, '{}', 1),
    ('Medikal Ölçüm Cihazları', 'olcum_araligi', 'Ölçüm aralığı', 'TEXT', NULL, '{}', 2),
    ('Medikal Ölçüm Cihazları', 'olcum_hassasiyeti', 'Ölçüm hassasiyeti', 'TEXT', NULL, '{}', 3),
    ('Medikal Ölçüm Cihazları', 'olcum_yontemi', 'Ölçüm yöntemi', 'TEXT', NULL, '{}', 4),
    ('Medikal Ölçüm Cihazları', 'ekran_tipi', 'Ekran tipi', 'TEXT', NULL, '{}', 5),
    ('Medikal Ölçüm Cihazları', 'guc_kaynagi', 'Güç kaynağı', 'TEXT', NULL, '{}', 6),
    ('Medikal Ölçüm Cihazları', 'batarya', 'Batarya', 'TEXT', NULL, '{}', 7),
    ('Medikal Ölçüm Cihazları', 'kalibrasyon_bilgisi', 'Kalibrasyon bilgisi', 'TEXT', NULL, '{}', 8),
    ('Medikal Ölçüm Cihazları', 'garanti_suresi', 'Garanti süresi', 'NUMBER', 'ay', '{}', 9),
    ('Hasta Bakım Ürünleri', 'urun_tipi', 'Ürün tipi', 'TEXT', NULL, '{}', 0),
    ('Hasta Bakım Ürünleri', 'beden', 'Beden', 'SELECT', NULL, '{"XS","S","M","L","XL","XXL","Standart"}', 1),
    ('Hasta Bakım Ürünleri', 'emicilik_kapasitesi', 'Emicilik kapasitesi', 'TEXT', NULL, '{}', 2),
    ('Hasta Bakım Ürünleri', 'paket_icerigi', 'Paket içeriği', 'TEXT', NULL, '{}', 3),
    ('Hasta Bakım Ürünleri', 'malzeme', 'Malzeme', 'TEXT', NULL, '{}', 4),
    ('Hasta Bakım Ürünleri', 'kullanici_grubu', 'Kullanıcı grubu', 'MULTI_SELECT', NULL, '{"Yetişkin","Çocuk","Bebek"}', 5),
    ('Hasta Bakım Ürünleri', 'tek_kullanimlik', 'Tek kullanımlık', 'BOOLEAN', NULL, '{}', 6),
    ('Ortopedik Ürünler', 'urun_tipi', 'Ürün tipi', 'TEXT', NULL, '{}', 0),
    ('Ortopedik Ürünler', 'beden', 'Beden', 'SELECT', NULL, '{"XS","S","M","L","XL","XXL","Standart"}', 1),
    ('Ortopedik Ürünler', 'olcu', 'Ölçü', 'TEXT', NULL, '{}', 2),
    ('Ortopedik Ürünler', 'malzeme', 'Malzeme', 'TEXT', NULL, '{}', 3),
    ('Ortopedik Ürünler', 'sag_sol_cift_tarafli', 'Sağ/sol/çift taraflı', 'SELECT', NULL, '{"Sağ","Sol","Çift taraflı"}', 4),
    ('Ortopedik Ürünler', 'ayarlanabilirlik', 'Ayarlanabilirlik', 'BOOLEAN', NULL, '{}', 5),
    ('Ortopedik Ürünler', 'kullanici_grubu', 'Kullanıcı grubu', 'MULTI_SELECT', NULL, '{"Yetişkin","Çocuk","Bebek"}', 6),
    ('Ortopedik Ürünler', 'renk', 'Renk', 'TEXT', NULL, '{}', 7),
    ('Medikal Sarf Malzemeleri', 'urun_tipi', 'Ürün tipi', 'TEXT', NULL, '{}', 0),
    ('Medikal Sarf Malzemeleri', 'malzeme', 'Malzeme', 'TEXT', NULL, '{}', 1),
    ('Medikal Sarf Malzemeleri', 'boyut', 'Boyut', 'TEXT', NULL, '{}', 2),
    ('Medikal Sarf Malzemeleri', 'uzunluk', 'Uzunluk', 'NUMBER', 'cm', '{}', 3),
    ('Medikal Sarf Malzemeleri', 'sterilite', 'Sterilite', 'SELECT', NULL, '{"Steril","Steril değil"}', 4),
    ('Medikal Sarf Malzemeleri', 'tek_kullanimlik', 'Tek kullanımlık', 'BOOLEAN', NULL, '{}', 5),
    ('Medikal Sarf Malzemeleri', 'lateks_durumu', 'Lateks durumu', 'SELECT', NULL, '{"Lateks içerir","Lateks içermez"}', 6),
    ('Medikal Sarf Malzemeleri', 'paket_icerigi', 'Paket içeriği', 'TEXT', NULL, '{}', 7),
    ('Medikal Sarf Malzemeleri', 'baglanti_tipi', 'Bağlantı tipi', 'TEXT', NULL, '{}', 8),
    ('Oksijen Cihazları', 'cihaz_tipi', 'Cihaz tipi', 'TEXT', NULL, '{}', 0),
    ('Oksijen Cihazları', 'oksijen_cikis_kapasitesi', 'Oksijen çıkış kapasitesi', 'NUMBER', 'L/dk', '{}', 1),
    ('Oksijen Cihazları', 'akis_araligi', 'Akış aralığı', 'TEXT', 'L/dk', '{}', 2),
    ('Oksijen Cihazları', 'oksijen_safligi', 'Oksijen saflığı', 'TEXT', '%', '{}', 3),
    ('Oksijen Cihazları', 'guc_tuketimi', 'Güç tüketimi', 'NUMBER', 'W', '{}', 4),
    ('Oksijen Cihazları', 'ses_seviyesi', 'Ses seviyesi', 'NUMBER', 'dB', '{}', 5),
    ('Oksijen Cihazları', 'ekran', 'Ekran', 'TEXT', NULL, '{}', 6),
    ('Oksijen Cihazları', 'alarm_ozellikleri', 'Alarm özellikleri', 'TEXT', NULL, '{}', 7),
    ('Oksijen Cihazları', 'garanti_suresi', 'Garanti süresi', 'NUMBER', 'ay', '{}', 8)
) AS f("template", "key", "name", "type", "unit", "options", "sortOrder")
JOIN "attribute_templates" AS t ON t."name" = f."template";

-- A subcategory without its own template uses the one of its parent.
UPDATE "categories" AS c
SET "attributeTemplateId" = t."id"
FROM (
  VALUES
    ('İşitme Cihazları', 'kulak-arkasi-isitme-cihazlari'),
    ('İşitme Cihazları', 'kulak-ici-isitme-cihazlari'),
    ('İşitme Cihazları', 'isitme-cihazlari'),
    ('Oksijen ve Solunum Ürünleri', 'solunum-oksijen-cihazlari'),
    ('Oksijen ve Solunum Ürünleri', 'nebulizatorler'),
    ('Medikal Ölçüm Cihazları', 'medikal-cihazlar'),
    ('Hasta Bakım Ürünleri', 'hasta-bakim-urunleri'),
    ('Hasta Bakım Ürünleri', 'hasta-bezleri'),
    ('Hasta Bakım Ürünleri', 'yatak-koruyucu-alt-acma'),
    ('Ortopedik Ürünler', 'ortopedi-hareket-destegi'),
    ('Medikal Sarf Malzemeleri', 'medikal-sarf-malzemeleri'),
    ('Oksijen Cihazları', 'oksijen-konsantratorleri'),
    ('Oksijen Cihazları', 'cpap-cihazlari'),
    ('Oksijen Cihazları', 'bipap-cihazlari'),
    ('Oksijen Cihazları', 'oksijen-cihazlari')
) AS m("template", "slug")
JOIN "attribute_templates" AS t ON t."name" = m."template"
WHERE c."slug" = m."slug";
