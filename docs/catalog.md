# Catalog Operations

Production catalog architecture for FurkanSoğutma (API + Admin).

## Product architecture

- `Product`: SKU (unique), barcode, name, slug (unique), description, VAT, brand, category, `active`, SEO (`metaTitle`, `metaDescription`)
- New product form fills in the next `ST00001` style code (`GET /admin/products/next-sku`, highest existing + 1); it can be changed then or later. Two people can get the same suggestion; the second save is refused and gets a new number
- Soft delete only (`active=false`) — order history snapshots are never hard-deleted
- Public catalog returns only products that pass `webVisible()` (see Web publishing)
- Admin list supports server-side pagination, search (name/SKU/barcode/brand/category), filter, sort

## Sales channels

| Field | New product | Effect |
|-------|-------------|--------|
| `active` | true | Off: sold nowhere |
| `posEnabled` | true | Found and sold at the POS |
| `webEnabled` | false | Shown and sold in the web store |
| `publishedAt` | empty | First publishing time |

- `POST /admin/products/bulk-web` is the only way to publish. It skips incomplete products and returns what is missing; `dryRun: true` only checks
- `POST /admin/products/bulk-edit`: brand, category, POS state, SEO templates (`{ad}` `{marka}` `{kategori}` `{kod}`)
- `POST /admin/inventory/bulk`: stock SET / INCREASE / DECREASE
- Migration `20270102100000_product_channels` keeps every product that was public before it public

## Web publishing

- State is derived, not stored (`webStatus`): `PUBLISHED` = `webEnabled`; `UNPUBLISHED` = was published before; otherwise `READY` when nothing is missing, else `DRAFT`
- Required: active, name, active category, retail price valid now, description, image, SEO title, SEO description, valid slug
- One rule, `webVisible()` in `product-web.ts`, is used by every public list, page, showcase, campaign, category count and the favorites list. A published product that loses a required field disappears until it is completed
- Cart and checkout use the looser `isWebVisible()` (active and published), so removing an image does not break a started checkout
- Admin list filters: `webStatus`, `webReady=true|false`
- `GET /admin/products/slug?text=&excludeId=`: checks an address or builds a free one

## Bulk images

- Admin: `/products/images`. File name = SKU or barcode, optional image number: `TNS-001.jpg`, `TNS-001-2.jpg`
- `POST /admin/products/images/match` returns `MATCHED`, `NOT_FOUND`, `AMBIGUOUS` or `DUPLICATE` per file (max 200); then the normal presign and register calls run per file
- `contentHash` (SHA-256, unique per product) stops the same image twice. Images uploaded before this column have no hash and are not compared

## Category

- Nested via `parentId`
- Fields: name, slug, parent, image, sortOrder, active
- Delete is soft-deactivate (never hard delete when children/products exist)

## Brand

- Fields: name, slug (unique), logo, description, sortOrder, active
- Logo may be an R2 public URL

## Attributes

- `ProductAttribute`: name/value/sortOrder rows per product
- Admin product edit → Özellikler tab

## Compatibility

- `ProductCompatibility`: manufacturer, model, modelYear, notes
- Admin product edit → Uyumluluk tab

## Pricing

- `ProductPrice` types: RETAIL, CAMPAIGN, WHOLESALE, CORPORATE
- `CustomerPrice` for customer-specific amounts
- Negative prices rejected; `validFrom`/`validTo` validated
- Resolution is centralized in `PriceService` (never trust client prices)

## Inventory

- Available = `quantity - reservedQuantity` (backend)
- Critical: `availableQuantity <= minimumQuantity`
- Increase/decrease create `InventoryTransaction` atomically
- Decrease cannot exceed available stock

## R2 (Cloudflare)

- Env: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL`, `R2_MAX_UPLOAD_BYTES`, `R2_PRESIGN_TTL_SECONDS`
- Secrets never exposed to frontend
- The presigned PUT signs `content-type;host`; the browser must send the same `Content-Type` it asked for
- Upload fails: the admin shows R2's error code. `AccessDenied` = the API token lacks *Object Read & Write* on this bucket; `SignatureDoesNotMatch` / `InvalidAccessKeyId` = wrong key pair
- Check the live settings inside the API container (writes and deletes one tiny test image, prints no secrets): `node dist/cli/r2-check.js`
- Flow: `POST /admin/uploads/presign` → browser PUT → `POST /admin/products/:id/images`
- Object keys: `products/{uuid}.ext` (filename not used as key)
- Allowed: JPEG/PNG/WEBP
- Image delete: DB first, then R2 (failures logged for orphan cleanup via `objectKey`)

## Bulk import

- Preview → validate → confirm → result
- Job model: `ImportJob` + `ImportRowResult`
- Status: PENDING / READY / PROCESSING / COMPLETED / PARTIAL / FAILED
- Batch size: `IMPORT_BATCH_SIZE` (default 100)
- Max rows: `MAX_IMPORT_ROWS` (default 5000)
- Product upsert by SKU
- See [import-format.md](./import-format.md)

## Bulk price / stock

- `/admin/imports/prices/*` and `/admin/imports/stock/*`
- Stock operations: SET / INCREASE / DECREASE with InventoryTransaction
- Requires `import.create` permission + audit log

## Audit log

- `AuditLog`: adminUserId, action, entityType, entityId, metadata, createdAt
- Actions include PRODUCT_*, PRICE_*, STOCK_*, BULK_*, IMAGE_*
- Admin UI: `/audit` (`audit.read`)

## Payment note

Active payment method remains **bank transfer / EFT only**. Catalog does not introduce card providers.

## Teknik özellik şablonları

- Şablon (`attribute_templates`) hangi özelliklerin sorulacağını, `product_attributes` ise ürünün gerçek değerini tutar. Şablonu değiştirmek veya silinen bir alan, ürünlerdeki değerlere dokunmaz.
- Bir kategori tek bir şablona bağlanır. Ürünün kategorisinden başlanır, etkin şablon yoksa üst kategoriye çıkılır; hiç yoksa özellik elle eklenir.
- Alan ile değer `key` (sistem anahtarı) üzerinden eşleşir. Anahtar sonradan değişmez; alanın adı değişebilir. Anahtarı olmayan eski satırlarda ad kullanılır.
- Başlangıç şablonlarını `20270102170000_attribute_templates` migration'ı mevcut kategori adreslerine (slug) göre bağlar; kategori veya ürün değeri oluşturmaz.
- Zorunlu alanlar yalnız teknik özellikler kaydedilirken denetlenir; ürünün diğer bilgilerini kaydetmeyi engellemez.
- Mağaza, özellikleri üründeki kayıtlı sırayla gösterir. Yeni özellik şablondaki yerine eklenir; "Şablon sırasına diz" eski ürünleri düzeltir.
- Excel: `Ürün Kodu, Özellik Adı, Değer, Birim`. Ürün kodu ve özellik adıyla eşleşir, varsa günceller, yoksa ekler, dosyada olmayanı silmez. Birim boşsa mevcut birim, yeni özellikte şablondaki birim kullanılır.
