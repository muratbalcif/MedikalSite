# POS Faz 3 Raporu: Stok ve Envanter

> **Güncelleme (02.01.2027):** Migration ve e2e testleri daha sonra canlı olmayan bir PostgreSQL üzerinde çalıştırıldı ve geçti. Aşağıdaki "çalıştırılmadı" ifadeleri bu raporun yazıldığı ana aittir. Güncel sonuçlar: [PHASE_3_FINAL_AUDIT_REPORT.md](../PHASE_3_FINAL_AUDIT_REPORT.md).

Tarih: 2 Ocak 2027. Dal: `feature/pos-phase-3-inventory` (`feature/pos-phase-2` üzerinden).
Canlı sunucuya ve veritabanına dokunulmadı. Migration hiçbir yerde çalıştırılmadı, deploy yapılmadı.

## Durum: kod hazır, Faz 3 henüz tamamlanmış sayılmamalı

Tamamlanma koşullarından **"e2e testleri başarılı" karşılanmadı.** Yerelde migration çalıştırılmaması ve API/Admin CI iş akışlarının kapalı kalması istendiği için şunlar gerçek PostgreSQL üzerinde hiç denenmedi:

- migration dosyası (şemayla çevrimdışı karşılaştırıldı, uyuşuyor),
- satır kilitleri ve eş zamanlı işlemler (birim testleri bellekteki sahte veritabanı kullanır),
- stok listesi ve raporların ham SQL sorguları,
- `api/test/stock.e2e-spec.ts` ve uyarlanan diğer e2e testleri (yalnız tip denetiminden geçti).

Canlıya çıkmadan önce `npx prisma migrate deploy` ve `npm run test:e2e`, canlı olmayan boş bir veritabanında çalıştırılmalıdır.

## Geliştirilen özellikler

| Alan | Yapılan |
|---|---|
| Depolar | Oluşturma, düzenleme, pasife alma, varsayılan seçme, silme, kullanıcı atama. Varsayılan, stoklu veya kullanılmış depo silinemez |
| Stok giriş / çıkış | Ürün arama, barkod, miktar, birim maliyet, belge no, açıklama; kaydetmeden önce özet. Aynı istek ikinci kez işlenmez |
| Transfer | Taslak, onay bekliyor, onaylandı, tamamlandı, iptal. Çıkış ve giriş tek işlemde yazılır; tamamlanan değişmez, tekrar tamamlanmaz |
| Sayım | Barkodla veya listeden; yüzde, eksik, fazla, fark. Fark, tamamlama anındaki stoğa uygulanır, aradaki satışlar korunur. Sayılmayan ürünün stoğu değişmez |
| Kritik stok | Ürün ve depo bazında asgari stok; kritik, biten, asgarinin altında listeleri. Uyarı mevcut bildirim altyapısıyla, ürün, depo ve kullanıcı başına günde bir kez |
| Raporlar | Depo bazında stok değeri, işlem türüne göre hareket toplamları, kontrol panelinde altı kart |
| POS | Yetkiye göre depo seçimi, stok uyarısı, yetersiz stokta satışın engellenmesi, iadede "Hasarlı" seçeneği |

### Kurallar

- Her depo için stok mevcut `inventories` tablosunda tutulur; ikinci bir stok tablosu yoktur. Tüm değişiklikler tek serviste, hareket kaydıyla aynı işlemde yazılır.
- Mevcut stoklar migration ile "Ana Depo"ya bağlanır, miktarlar değişmez.
- Web siparişleri, toplu aktarımlar ve eski stok uçları varsayılan depoyu kullanır. Sipariş iptali ve iadesi, ürünün ayrıldığı depoya döner. POS iadesi, satışın yapıldığı depoya döner.
- Depoya atanan kullanıcı yalnız o depolarda çalışır. Ataması olmayan kullanıcı varsayılan depoda çalışır. Transfer için iki depoya da yetki gerekir.
- Yalnız kasiyer rolü olan kullanıcı stok ekranlarında ve uçlarında 403 alır.

İstenen hareket türlerinden bazıları var olan adlarla karşılanır: SALE_OUT = `SALE`, SALE_RETURN = `RETURN`, MANUAL_IN = `STOCK_IN`, MANUAL_OUT = `STOCK_OUT`. `stock.write` yetkisinin karşılığı var olan `stock.update` yetkisidir.

## Veritabanı

Migration: `api/prisma/migrations/20270102200000_warehouses_stock/migration.sql`

- Yeni modeller: `Warehouse`, `WarehouseUser`, `StockTransfer`, `StockTransferItem`, `StockCount`, `StockCountItem`.
- Genişleyenler: `Inventory` (depo, azami stok), `InventoryTransaction` (birim maliyet, belge no), `PosRegister` ve `PosSale` (depo), `PosReturnItem` (stoğa alındı mı), hareket ve bildirim türleri.
- Veri silinmez. Kaldırılan tek şey `inventories_productId_key` dizinidir; yerine ürün + depo dizini gelir.
- Eksi stok veritabanı kuralıyla da engellenir. Kural eski satırları denetlemez; eksi kalmış eski bir satır varsa o satır değiştirilirken hata verir.
- Yeni yetkiler `SUPER_ADMIN` ve `STOCK_MANAGER` rollerine eklenir; `warehouse.manage` yalnız `SUPER_ADMIN`'e.

## API uçları (`/api/v1/admin`)

| Uç | İş |
|---|---|
| `GET stock`, `stock/critical`, `stock/overview`, `stock/products`, `stock/movements`, `stock/:productId` | Liste, kritikler, özet, arama, hareketler, ürün |
| `POST stock/in`, `stock/out`, `stock/adjust`; `PATCH stock/:productId/limits` | Giriş, çıkış, düzeltme, asgari ve azami |
| `GET`, `POST stock/transfers`; `GET`, `PATCH stock/transfers/:id`; `POST …/approve`, `complete`, `cancel` | Transfer |
| `GET`, `POST stock/counts`; `GET stock/counts/:id`; `PUT …/items`; `POST …/complete`, `cancel` | Sayım |
| `GET stock/reports/value`, `stock/reports/movements` | Raporlar |
| `GET`, `POST warehouses`; `GET`, `PATCH`, `DELETE warehouses/:id`; `POST …/default`; `PUT …/users`; `GET warehouses/staff` | Depolar |

Var olan `/admin/inventory` uçları korunur. POS uçlarına isteğe bağlı `warehouseId` ve `restock` eklendi.

## Ekranlar ve dosyalar

- **Admin** (`admin/app/(admin)/inventory/`): genel bakış, ürün stokları, hareketler, giriş, çıkış, depolar ve ayrıntısı, transferler (yeni, ayrıntı), sayım ve ayrıntısı, kritik stoklar, raporlar. Ortak parçalar `admin/components/stock/`, istekler `admin/services/stock.service.ts`. Menü, kontrol paneli ve kasa ekranı güncellendi.
- **API** (`api/src/modules/inventory/`): `inventory`, `stock-access`, `stock-documents`, `stock-reports`, `warehouses` servisleri, iki yeni controller. `orders`, `imports`, `products`, `pos`, `notifications` bunlara uyarlandı.
- **POS** (`pos/src/`): `PosPage.tsx`, `ReturnModal.tsx`, `App.tsx`, iki store, `api/pos.ts`.
- **CI**: `admin.yml` dosyasına birim testi adımı eklendi. İş akışı kapalı durmaktadır.

## Kontroller

| Kontrol | Sonuç |
|---|---|
| API birim testleri | 517/517 |
| POS testleri | 97/97 |
| Admin birim testleri | 36/36 |
| POS Rust testleri (Mac) | 6/6 |
| API, Admin ve POS web derlemesi | Başarılı |
| Admin ve POS tip ve lint denetimi | Değişen kodda hata yok; Admin test dosyalarında eski 5 tip hatası duruyor |
| API lint | Yeni hata yok. Dokunulan eski test dosyalarında önceden kalan 21 hata duruyor; API CI açılırsa lint adımı bunlarda kalır |
| Admin ekranları, tarayıcı | 1024×768 boyutunda sahte API ile: giriş, çıkış hatası, transfer, sayım, kasiyer engeli |
| e2e testleri | **Çalıştırılmadı** |
| Migration | **Çalıştırılmadı** |
| Windows kurulum dosyası, gerçek barkod okuyucu | **Denenmedi** |

## Bilinen eksikler

- Projede tedarikçi modeli yok; girişte tedarikçi alanı yerine açıklama kullanılır.
- Stok değeri, ürünün birim maliyet yazılmış son girişinden hesaplanır. Maliyeti bilinmeyenler ayrı sayılır, tahmin edilmez.
- Web siparişi iadesinde "hasarlı" seçeneği yok; iade sonrası "Hasarlı ürün" nedeniyle stok çıkışı yapılır.
- Stoklar depolar arasında kendiliğinden birleştirilmez: web sitesi yalnız varsayılan deponun stoğunu gösterir.

## Canlıya alma adımları (ayrıca onay gerekir)

1. Canlı olmayan bir veritabanında migration ve e2e testlerini çalıştırmak.
2. Canlı veritabanını yedeklemek. `SELECT count(*) FROM inventories WHERE quantity < 0 OR "reservedQuantity" > quantity;` sonucunun 0 olduğunu görmek.
3. Kısa bir bakım arası vermek: eski API yeni dizinle stok kaydedemez, bu yüzden migration ile yeni API birlikte yayınlanmalıdır.
4. Sonra Admin, en son POS yayınlanır.

`main` dalına birleştirme, `pos/` değiştiği için **"POS Windows Release" iş akışını başlatır ve kurulum dosyasını canlı sunucuya gönderir.** Yeni POS eski API ile de çalışacak biçimde yazıldı, yine de önce API'nin yayınlanması önerilir.
