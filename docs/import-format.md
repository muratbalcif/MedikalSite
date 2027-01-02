# Import format (CSV / XLSX)

All bulk imports: **upload → parse → validate → preview → confirm → result**.

Nothing is written to catalog tables until **confirm**.

Files use Turkish column headers. The English names in parentheses, and the codes RETAIL, SET, INCREASE etc., still work. Headers live in `import-headers.ts`.

## Product import columns

| Column | Required | Notes |
|--------|----------|-------|
| Ürün Kodu (`sku`) | no | Unique upsert key (uppercase). Empty: matched by barcode, otherwise a `URN-XXXXXXXX` code is created |
| Barkod (`barcode`) | no | Must be unique if set |
| Ürün Adı (`name`) | new products | |
| Açıklama (`description`) | no | |
| Marka (`brand`) | new products | Brand **name** or **slug**, any letter case |
| Kategori (`category`) | new products | Category **name** or **slug**, any letter case |
| KDV Oranı (`vatRate`) | no | 0–100, default 20 |
| Perakende Fiyatı (`retailPrice`) | no | Decimal ≥ 0. Without a price the product cannot be sold |
| Kampanya Fiyatı (`campaignPrice`) | no | Decimal ≥ 0 |
| Toptan Fiyatı (`wholesalePrice`) | no | Decimal ≥ 0 |
| Kurumsal Fiyatı (`corporatePrice`) | no | Decimal ≥ 0 |
| Stok (`stock`) | no | Absolute SET quantity ≥ 0 |
| Minimum Stok (`minimumStock`) | no | ≥ 0 |
| Aktif (`active`) | no | Evet/Hayır, true/false, 1/0 |
| URL Adresi (`slug`) | no | Auto from name (TR-normalized) if empty |

### Validation errors (examples)

- Ürün kodu eksik / Ürün kodu dosyada tekrar ediyor
- Perakende fiyatı sayı değil: "abc" / Stok tam sayı olmalı: "3,7"
- Fiyat belirsiz, binlik ayırıcı kullanmayın: "1.250" (write 1250 or 1250,00)
- Marka bulunamadı / Kategori bulunamadı

### Upsert

- Existing SKU → UPDATE (filled cells only; empty cells and the product address stay) or skip, as chosen on the screen
- New SKU → CREATE with inventory, address and SEO texts. It is on sale at the POS at once and a **draft** in the web store (see [catalog.md](./catalog.md#sales-channels))
- Stock changes create an `InventoryTransaction`; stock cannot go below what orders have reserved
- Images are not imported; products without one show the placeholder

### Unmatched brands and categories

The preview lists names that do not exist. **Eksik markaların hepsini aç** creates all missing brands at once (`POST /admin/brands/bulk`, existing slugs stay as they are). The admin picks an existing record or creates one (new categories start hidden), then the file is checked again. The choice is sent in the `options` form field: `{"existing":"update"|"skip","brandMap":{},"categoryMap":{}}`.

### Result and retry

Applies to product, price and stock files.

- The result counts created, updated, skipped and failed rows. A failed row does not undo the others
- Confirming a `PARTIAL` or `FAILED` job again runs only the failed rows. A completed job answers 409, and so does a job that is already running
- A job cut off by a restart can be continued after 15 minutes from **Aktarım geçmişi**; finished rows are not written again

## Price import columns

| Column | Required |
|--------|----------|
| Ürün Kodu (`sku`) | yes |
| Fiyat Tipi (`priceType`) | yes (Perakende / Kampanya / Toptan / Kurumsal) |
| Fiyat (`price`) | yes (≥ 0) |
| Başlangıç Tarihi (`validFrom`) | no (ISO date) |
| Bitiş Tarihi (`validTo`) | no (must be ≥ validFrom) |

## Stock import columns

| Column | Required |
|--------|----------|
| Ürün Kodu (`sku`) | yes |
| Miktar (`quantity`) | yes (≥ 0) |
| İşlem (`operation`) | yes (Eşitle / Artır / Azalt) |
| Neden (`reason`) | no |

DECREASE cannot exceed available stock. Every row creates an `InventoryTransaction`.

## Limits

- `MAX_IMPORT_ROWS` (default 5000)
- `IMPORT_BATCH_SIZE` (default 100)
- File size: products 15MB, price/stock 10MB

## Error export

- `GET /admin/imports/:id/errors.xlsx`: failed rows as uploaded, with the reason. Correct and upload the same file again
- `GET /admin/imports/:id/errors.csv` → `Satır,Ürün Kodu,Hata`

CSV files may use `,` or `;` as separator.
