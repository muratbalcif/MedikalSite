# Import format (CSV / XLSX)

All bulk imports: **upload → parse → validate → preview → confirm → result**.

Nothing is written to catalog tables until **confirm**.

Files use Turkish column headers. The English names in parentheses, and the codes RETAIL, SET, INCREASE etc., still work. Headers live in `import-headers.ts`.

## Product import columns

| Column | Required | Notes |
|--------|----------|-------|
| Ürün Kodu (`sku`) | yes | Unique upsert key (uppercase) |
| Barkod (`barcode`) | no | Must be unique if set |
| Ürün Adı (`name`) | yes | |
| Açıklama (`description`) | no | |
| Marka (`brand`) | yes | Brand **name** or **slug** |
| Kategori (`category`) | yes | Category **name** or **slug** |
| KDV Oranı (`vatRate`) | no | 0–100, default 20 |
| Perakende Fiyatı (`retailPrice`) | no | Decimal ≥ 0 |
| Kampanya Fiyatı (`campaignPrice`) | no | Decimal ≥ 0 |
| Toptan Fiyatı (`wholesalePrice`) | no | Decimal ≥ 0 |
| Kurumsal Fiyatı (`corporatePrice`) | no | Decimal ≥ 0 |
| Stok (`stock`) | no | Absolute SET quantity ≥ 0 |
| Minimum Stok (`minimumStock`) | no | ≥ 0 |
| Aktif (`active`) | no | Evet/Hayır, true/false, 1/0 |
| URL Adresi (`slug`) | no | Auto from name (TR-normalized) if empty |

### Validation errors (examples)

- Ürün kodu eksik / Ürün kodu dosyada tekrar ediyor
- Fiyat geçersiz / KDV oranı geçersiz / Stok geçersiz
- Marka bulunamadı / Kategori bulunamadı

### Upsert

- Existing SKU → UPDATE
- New SKU → CREATE (+ inventory row)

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

`GET /admin/imports/:id/errors.csv` → `Satır,Ürün Kodu,Hata`
