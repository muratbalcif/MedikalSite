# Faz 4 – Satın Alma ve Tedarikçi Yönetimi Raporu

Tarih: 2 Ocak 2027 · Dal: `feature/pos-phase-4-purchasing` (Faz 3 dalından açıldı)

**Durum:** Kod, ekranlar ve testler tamam. Değişiklikler bu dalda, PR ile incelemeye sunuldu; birleştirme veya deploy yapılmadı. Canlı sunucuya ve canlı veritabanına bağlanılmadı.

**Bağımlılık:** Faz 4, Faz 3'ün depo yapısını kullanır. Faz 3, [PR #23](https://github.com/muratbalcif/MedikalSite/pull/23) ile 2 Ocak 2027'de `main` dalına birleşti.

## 1. Yapılanlar

| Konu | Sonuç |
|---|---|
| Tedarikçi | Ekleme, düzenleme, pasife alma; otomatik kod (`TED-00001`). Silme ucu yok. |
| Alış faturası | Taslak, düzenleme, onay, iptal. KDV ve iskonto satır bazında. |
| Onay | Stok, stok hareketi, maliyet, borç ve durum tek veritabanı işleminde. |
| İade | Alış faturasına bağlı; stok ve borç birlikte düşer. Alınandan veya stoktakinden fazlası reddedilir. |
| Ödeme | Kısmi, tam veya faturasız (cari hesaba). Ters kayıtla geri alınır. |
| Cari hesap | Borç, alacak ve yürüyen bakiyeli ekstre; borç ve alacak düzeltme. |
| Raporlar | 9 rapor; Excel ve PDF. |

### Alınan kararlar

- **Maliyet yöntemi: hareketli ağırlıklı ortalama, KDV hariç, tüm depolar birlikte.** Stok parti (lot) bazında tutulmadığı için FIFO bu yapıda uygulanamaz. Son alış maliyeti ayrıca saklanır. Alışta ortalama yeniden hesaplanır; iade ve iptalde ürün kendi alış maliyetiyle düşülür.
- **Satış maliyeti:** Her satışın o anki ortalama maliyeti, satışın stok hareketine yazılır ve sonra değişmez. Sistemde daha önce satış maliyeti tutulmuyordu. Eski satışların maliyeti boş bırakıldı, tahmin edilmedi.
- **Maliyeti bilinmeyen eski stok:** İlk alışın maliyeti, eldeki eski adetler için de geçerli sayılır.
- **Maliyet ayrı tabloda:** Ürün yanıtlarında yanlışlıkla görünmemesi için `products` tablosuna eklenmedi.
- **Cari kayıtlar değiştirilemez:** Güncelleme ve silme veritabanında da engellenir. Hata ters kayıtla düzeltilir.
- **Kasa:** Projede kasa defteri yok. Ödeme servisi (`SupplierPaymentsService`) Faz 6 finans modülünün bağlanacağı yerdir.
- **Stok değeri raporu:** Artık son maliyet yerine ortalama maliyeti kullanır. Faz 3 ekranındaki tutar bu nedenle değişebilir.
- **Stok Giriş ekranı** aynen çalışır; maliyet yazılırsa ortalamaya katılır.

## 2. Prisma modelleri

Yeni: `Supplier`, `PurchaseInvoice` (alış ve iade), `PurchaseItem`, `SupplierPayment`, `SupplierTransaction`, `ProductCost`.

Değişen: `InventoryTransactionType` içine `PURCHASE_RETURN` eklendi. `InventoryTransaction.unitCost` 2 yerine 4 ondalık tutar. Paralel stok tablosu açılmadı; tutarların tamamı `Decimal`.

## 3. Migration

`api/prisma/migrations/20270103090000_purchasing/migration.sql`

- Yalnızca ekleme yapar; veri silmez. Kayıtlı stok giriş maliyetlerinden başlangıç ortalamasını hesaplar.
- İzinleri mevcut rollere kendisi ekler; seed gerekmez.
- Yalnızca yerel ve geçici PostgreSQL 16 üzerinde çalıştırıldı.

## 4. API uçları

`/api/v1/admin/suppliers`

| Uç | İzin |
|---|---|
| `GET /`, `GET /:id`, `/:id/products`, `/:id/open-invoices`, `/:id/statement`, `GET /payments` | `supplier.read` |
| `POST /`, `PATCH /:id` | `supplier.write` |
| `POST /payments`, `/payments/:id/reverse`, `/:id/adjustments`, `/transactions/:id/reverse` | `supplier.payment` |

`/api/v1/admin/purchasing`

| Uç | İzin |
|---|---|
| `GET /overview`, `/warehouses`, `/invoices`, `/invoices/:id` | `purchasing.read` |
| `GET /products`, `POST /invoices`, `PUT /invoices/:id` | `purchasing.write` |
| `POST /invoices/:id/approve` | `purchasing.approve` |
| `POST /invoices/:id/cancel` | `purchasing.cancel` |
| `POST /invoices/:id/returns` | `purchasing.return` |
| `GET /reports/:kind`, `/reports/:kind/excel` | `supplier.report` |

### Roller

| Rol | Yetki |
|---|---|
| Süper yönetici, Muhasebe | Tümü |
| Stok sorumlusu | Görme ve taslak yazma; onay ve ödeme yok |
| Kasiyer | Hiçbiri (24 uçta 403 ile doğrulandı) |

Faz 3 depo kuralı burada da geçerli: depo atanmamış bir kullanıcı yalnızca varsayılan depoda işlem yapar. Muhasebe başka depoların faturalarını da onaylayacaksa o depolara atanmalıdır.

## 5. Admin ekranları

SATIN ALMA menüsünde: Genel Bakış, Tedarikçiler, Alış Faturaları, Yeni Alış Faturası, Alış İadeleri, Tedarikçi Ödemeleri, Cari Hesaplar, Cari Ekstre, Satın Alma Raporları. Ayrıca tedarikçi ve fatura detay sayfaları.

- Fiyat alanı `1.250` yazımını reddeder; 1,25 mi 1250 mi olduğu belli değildir.
- PDF, tarayıcının yazdırma penceresindeki “PDF olarak kaydet” ile alınır. PDF kütüphanesi eklenmedi.

## 6. Test sonuçları

| Kontrol | Sonuç |
|---|---|
| API uçtan uca, gerçek PostgreSQL (tümü) | 173/173 |
| Bunun satın alma testleri | 12/12, ayrıca 3 kez tekrarlandı |
| API birim | 523/523 |
| Admin birim | 38/38 |
| POS birim | 97/97 |
| API, Admin, POS derleme | Geçti |
| PostgreSQL kilitlenme (deadlock) kaydı | 0 |
| Chrome'da gerçek API ile ekran denemesi | 39/39 (masaüstü ve tablet) |
| Eski veriye migration (2.000 stok satırı) | Geçti; miktarlar aynı kaldı |

İstenen senaryoların hepsi testlerde var: tedarikçi, taslak, düzenleme, onayda stok ve borç, çift onay, 8 eşzamanlı onay, kısmi ve tam ödeme, aynı anda iki ödeme, iade, yetersiz stok, geri alma (rollback) ve yetkisiz erişim. POS satışı sürerken eşzamanlı onay da denendi.

## 7. Kalan eksikler ve riskler

- **Telefon genişliği:** Admin panelinin sol menüsü dar ekranda kapanmıyor ve içeriğe az yer bırakıyor. Sorun tüm panelde, Faz 4'ten önce de vardı; düzeltilmedi.
- **Çift stok riski:** Aynı mal hem alış faturasıyla hem Stok Giriş ekranından girilirse stok iki kez artar. Alışlar artık yalnızca faturayla girilmeli.
- **Açılış borçları:** Mevcut tedarikçi borçları aktarılmadı. “Alacak düzeltme” ile açılış bakiyesi olarak girilebilir.
- **Cari hesaba yapılan ödeme** bakiyeyi düşürür ama belirli bir faturayı kapatmaz; o fatura “yaklaşan ödemeler” listesinde kalır.
- **Faturasız iade yok:** İade, sistemde kayıtlı bir alış faturasına bağlı olmalıdır.
- **Rapor sınırı:** 10.000 satırı aşan rapor, eksik toplam göstermemek için reddedilir.
- **Denenmedi:** canlı verinin kopyası, gerçek Windows kasa, barkod okuyucu ve yazıcı, Safari.
- **CI:** GitHub'da API ve Admin kontrolleri kararınız gereği kapalı; testler yerelde çalıştırıldı.

### POS uyumu

POS kodu değişmedi; testleri ve web derlemesi geçti. Windows paketi bu bilgisayarda derlenmedi.

### Canlıya alma sırası (ayrı onay gerekir)

1. Yedek alın.
2. Faz 3, sonra Faz 4 migration'ı; yeni API ile birlikte.
3. Admin paneli.

Faz 4 `pos/**` dosyalarına dokunmaz, bu yüzden POS Windows yayınını başlatmaz. “Production Deploy” iş akışı GitHub'da kapalıdır. Açılırsa `main` dalına her birleştirme, migration dahil canlıya alınır.

## 8. Değişen dosyalar

**Yeni**

- `api/prisma/migrations/20270103090000_purchasing/`
- `api/src/modules/purchasing/`
- `api/test/purchasing.e2e-spec.ts`
- `admin/app/(admin)/purchasing/`
- `admin/components/purchasing/`
- `admin/services/purchasing.service.ts`
- `admin/lib/purchase-math.ts` ve testi, `admin/lib/print-report.ts`

**Değişen**

- `api/prisma/schema.prisma`, `api/src/app.module.ts`
- `api/src/modules/admin/constants/permissions.ts`
- `api/src/modules/inventory/`: `inventory.module.ts`, `inventory.service.ts`, `stock-documents.service.ts`, `stock-reports.service.ts` ve üç test dosyası
- `admin/components/stock/stock-ui.tsx`, `admin/lib/enum-labels.ts`, `admin/lib/nav.ts`, `admin/services/stock.service.ts`
