# MedikalSite POS – Faz 1: Mevcut Sistem Analizi ve Teknik Mimari Tasarımı

| | |
|---|---|
| Tarih | 2 Ocak 2027 |
| İncelenen sürüm | `feature/auto-sku` dalı, `9090499` |
| Yapılan | Kod, Prisma şeması, migration dosyaları ve testler okundu; veritabanına bağlanmayan testler çalıştırıldı |
| Yapılmayan | Kod, şema, migration, veritabanı, VPS ve Docker'a dokunulmadı. Canlı sistem incelenmedi |

**Kanıt dili.** "Doğrulandı" = çalıştırılarak görüldü. Dosya ve satır verilen tespitler kod okumasına dayanır. "Olası" = kodun izin verdiği, ama gerçekleştirilerek denenmemiş risk. "Öneri" = bugün kodda olmayan tasarım.

## Yönetici özeti

Satışın çekirdeği sağlam: fiyatı sunucu belirliyor; satış, ödeme, stok ve cari kaydı tek veritabanı işleminde yazılıyor; stok satır kilidiyle düşüyor ve eksiye inmiyor. Bu çekirdek korunup genişletilmeli, yeniden yazılmamalı.

Eksikler mağaza işleyişinde: kasa açma/kapama, vardiya, fiş, satış bekletme, satış iptali, değişim ve fiyat değiştirme yok. Seri no, lot, son kullanma tarihi (SKT), garanti ve servis için veri modeli de yok.

Faz 2'den önce veya Faz 2 içinde ele alınması gereken bulgular:

| # | Bulgu | Etki | Kanıt |
|---|---|---|---|
| 1 | Her "Satışı tamamla" denemesi yeni bir tekrar anahtarı üretiyor | Yanıt kaybolur ve kasiyer yeniden basarsa aynı satış iki kez yazılabilir | `pos/src/features/pos/PosPage.tsx:268` |
| 2 | Aynı yöntemle iki ödeme varsa önceki iade iki kez düşülüyor | Haklı ikinci iade reddediliyor | **Doğrulandı**, `api/src/modules/pos/pos-return.service.ts:343` |
| 3 | Sepet indiriminin yuvarlama farkı son satıra yükleniyor | Küçük tutarlı son satır eksiye düşebiliyor | **Doğrulandı**, `api/src/modules/pos/pos.service.ts:648` |
| 4 | Ödeme dağılımı raporu iadeleri düşmüyor | Çekmecedeki nakit rapordan hesaplanamaz | `api/src/modules/pos/pos-reports.service.ts:170` |
| 5 | Kasiyer, numarasını bildiği her satışı ve tüm kasa raporlarını görebiliyor | Satış listesindeki "yalnız kendi satışları" sınırı aşılıyor | `api/src/modules/pos/pos.service.ts:223`, `api/src/modules/pos/admin-pos-phase5.controller.ts:48` |
| 6 | POS satışı faturaya bağlanamıyor | POS satışından e-fatura/e-arşiv üretilemez | `api/prisma/schema.prisma:1404` |

---

## 1. Proje mimarisi

### 1.1 Teknolojiler

| Katman | Kullanılan |
|---|---|
| Backend | NestJS 11, modüler monolit, `/api/v1` öneki |
| Veritabanı / ORM | PostgreSQL 16 / Prisma 6, 35 migration |
| Önbellek ve hız sınırı | Redis 7 (`api/src/modules/redis/redis-throttler.storage.ts`) |
| Web ve yönetim paneli | Next.js 15 (`web/`, `admin/`) |
| POS arayüzü | React 19, Vite, Zustand, React Query, decimal.js, zod (`pos/`) |
| Windows POS | Tauri 2 (Rust), `pos/src-tauri/` |
| Kimlik doğrulama | JWT: erişim 15 dk, yenileme 30 gün varsayılan (`api/src/config/env.validation.ts:24`); argon2 parola özeti |
| Yetkilendirme | Rol ve izin; `JwtAccessGuard` + `PermissionsGuard`. SUPER_ADMIN tüm izinlere sahip |
| Android | Kotlin, Compose, Hilt; minSdk 26, targetSdk 36 (`mobile/`) |
| Dağıtım | `docker-compose.production.yml`: postgres, redis, api, web, admin |

**State yönetimi.** Sepet Zustand içinde ve yalnız bellekte (`pos/src/store/pos-store.ts:57`). Ürün listesi IndexedDB'de saklanıyor (`pos/src/store/catalog-store.ts:120`). Sunucu verisi React Query ile okunuyor.

**API mimarisi.** Denetleyici → servis → Prisma. İş kuralları serviste. POS, stok/fiyat/cari servislerini yeniden yazmak yerine çağırıyor; bu doğru bir yapı.

### 1.2 Aynı arayüz, iki kabuk

```mermaid
flowchart LR
  UI["pos/src ortak React arayüzü"] --> T["Tauri: Windows POS"]
  UI --> A["admin /pos: tarayıcı ve Android tablet"]
  T --> API["NestJS API"]
  A --> API
  API --> DB[("PostgreSQL")]
  API --> R[("Redis")]
  T --> P["Windows yazıcı: yalnız etiket"]
```

HTTP istemcisi dışarıdan veriliyor (`configurePosHttp`). Yeni ekran bir kez yazılınca iki ortamda da çalışır.

**Android.** `mobile/` bir müşteri alışveriş uygulamasıdır; içinde POS veya barkod okuma kodu bulunmadı. Tablette POS, Chrome'da yönetim panelinin `/pos` sayfasıdır. Ayrı Android POS yazmak önerilmez.

**Yazdırma.** Yalnız etiket: `list_printers`, `print_raw`, `print_test_label` (`pos/src-tauri/src/lib.rs:7`). `print_raw` ham bayt gönderdiği için fiş altyapısının temeli olabilir. Gerçek Windows yazıcısında deneme bu fazda yapılmadı.

**Dağıtım notu.** `.github/workflows/deploy-production.yml` dosyası `main` dalına push ile tetiklenecek biçimde yazılı. Önceki çalışmada bu akışın GitHub'da elle kapatıldığı görülmüştü; bu fazda yeniden denetlenmedi. `main`'e birleştirmeden önce kontrol edilmeli.

### 1.3 POS klasörleri ve önemli dosyalar

| Yer | İçerik |
|---|---|
| `api/src/modules/pos/pos.controller.ts` | Kasa, ürün arama, katalog, satış, iade uçları |
| `api/src/modules/pos/pos.service.ts` | Satış motoru |
| `api/src/modules/pos/pos-return.service.ts` | İade motoru |
| `api/src/modules/pos/pos-admin.service.ts` | Kasa tanımı, satış listesi ve detayı |
| `api/src/modules/pos/pos-reports.service.ts` | Özet, X raporu, CSV |
| `api/src/modules/inventory/inventory.service.ts` | Stok hareketleri ve kilit |
| `api/src/modules/pricing/pricing.service.ts` | Fiyat çözümleme |
| `api/src/modules/payments/accounting.service.ts` | Cari defter |
| `api/src/modules/sales/sales.service.ts` | Panelden ayrı "tezgâh satışı" |
| `pos/src/features/pos/PosPage.tsx` | Ana satış ekranı |
| `pos/src/features/pos/RegisterSelectPage.tsx` | Kasa seçimi |
| `pos/src/components/` | Barkod, arama, sepet, ödeme, indirim, müşteri, iade pencereleri |
| `pos/src/store/` | Sepet ve çevrimdışı katalog |
| `pos/src/features/labels/` | Etiket tasarımı ve baskısı |
| `pos/src-tauri/src/` | Windows yazıcı erişimi |
| `admin/app/(pos)/pos/page.tsx` | Tarayıcı/tablet POS |
| `admin/app/(admin)/pos/` | Satışlar, kasalar, raporlar |
| `docs/pos.md`, `docs/pos-desktop.md` | Mevcut POS belgeleri |

---

## 2. POS mevcut durum analizi

Durum ölçütü:

- **TAMAMEN ÇALIŞIYOR:** kod tam, otomatik testi var, bilinen hata yok. Canlı mağaza denemesi anlamına gelmez.
- **KISMEN ÇALIŞIYOR:** temel iş yapılıyor, önemli eksik veya hata var.
- **EKSİK:** altyapının bir parçası var, kullanıcı işlevi kullanamıyor.
- **MEVCUT DEĞİL:** kod yok.
- **TEST EDİLMEMİŞ:** kod var, onu sınayan test bulunmadı.

| Fonksiyon | Durum | Dosya | Açıklama |
|---|---|---|---|
| POS ana ekranı | **KISMEN ÇALIŞIYOR** | `pos/src/features/pos/PosPage.tsx` | İki sütun. Favori, son satılan, bekleyen satış, satış geçmişi yok |
| Ürün arama | **TAMAMEN ÇALIŞIYOR** | `api/src/modules/pos/pos.service.ts:114` | Türkçe harf uyumlu; bağlantı yoksa kayıtlı listeden. Tekli alanda 25 sonuç, arama listesinde 12 satır gösterilir |
| Barkod okutma | **TAMAMEN ÇALIŞIYOR** | `pos/src/components/BarcodeInput.tsx` | Klavye gibi çalışan okuyucular için. Ürün başına tek barkod; fiziksel okuyucu bu fazda denenmedi |
| SKU ile arama | **TAMAMEN ÇALIŞIYOR** | `api/src/modules/pos/pos.service.ts:114` | Büyük/küçük harf duyarsız tam eşleşme önce gelir |
| Kategori ve alt kategori | **KISMEN ÇALIŞIYOR** | `pos/src/components/ProductSearch.tsx:20` | Düz açılır liste. Üst kategori seçilince alt kategorilerin ürünleri gelmez |
| Sepet yönetimi | **KISMEN ÇALIŞIYOR** | `pos/src/store/pos-store.ts:57` | Ekle/sil çalışır. Uygulama yenilenir veya kapanırsa sepet kaybolur |
| Ürün miktarı değiştirme | **KISMEN ÇALIŞIYOR** | `pos/src/components/CartPanel.tsx:73` | Yalnız +/−. `setQuantity` yazılmış ama hiçbir ekran çağırmıyor; 50 adet için 49 dokunuş gerekir |
| Fiyat değiştirme | **MEVCUT DEĞİL** | `api/src/modules/pos/pos.service.ts:385` | Sunucu istemci fiyatını yok sayar; bu bilinçli ve güvenli |
| Ürün indirimi | **EKSİK** | `pos/src/features/pos/PosPage.tsx:276` | API kabul ediyor; ekranda giriş yok, değer hep 0 |
| Sepet indirimi | **KISMEN ÇALIŞIYOR** | `pos/src/components/DiscountModal.tsx` | Tutar/yüzde çalışır. Yüzde indirim sepette ayrı satır görünmez; bulgu 3 |
| KDV hesaplama | **KISMEN ÇALIŞIYOR** | `api/src/modules/pos/pos.service.ts:400` | Sunucu KDV dahil fiyattan ayırır; sepette gösterilmez; bulgu 3 KDV'yi de etkiler |
| Satış tamamlama | **KISMEN ÇALIŞIYOR** | `api/src/modules/pos/pos.service.ts:256` | Sunucu tarafı atomik. Bulgu 1 açık |
| Ödeme alma | **KISMEN ÇALIŞIYOR** | `pos/src/components/PaymentModal.tsx` | Nakit, kart, havale, veresiye. Alınan para ve para üstü yok; banka referansı ekrandan girilemez |
| Çoklu ödeme | **KISMEN ÇALIŞIYOR** | `pos/src/components/PaymentModal.tsx:56` | Çalışır; eklenen satır silinemez; bulgu 2 |
| Kısmi ödeme | **KISMEN ÇALIŞIYOR** | `api/src/modules/pos/pos.service.ts:463` | Yalnız kalan tutar veresiye yazılırsa. Kapora/taksit yok |
| Cari satış | **KISMEN ÇALIŞIYOR** | `api/src/modules/pos/pos.service.ts:309` | Yalnız veresiye izinli **kurumsal** müşteri. Bireysel müşteriye veresiye yapılamaz |
| Satış bekletme | **MEVCUT DEĞİL** | — | — |
| Bekleyen satışı geri çağırma | **MEVCUT DEĞİL** | — | — |
| Satış iptali | **EKSİK** | `api/prisma/schema.prisma:1515` | İptal alanları tabloda var; yazan kod ve uç yok |
| İade | **KISMEN ÇALIŞIYOR** | `api/src/modules/pos/pos-return.service.ts:39` | Kısmi ve tam iade var. Bulgu 2; fişsiz arama, neden girişi ve hasarlı ürün ayrımı yok |
| Değişim | **MEVCUT DEĞİL** | — | Bugün: ayrı iade + ayrı satış |
| Satış geçmişi | **KISMEN ÇALIŞIYOR** | `admin/app/(admin)/pos/sales/page.tsx` | Panelde var; satış ekranında yok |
| Kasa açılışı | **EKSİK** | `api/prisma/schema.prisma:1497` | `openedAt` yalnız okunuyor, hiçbir yerde yazılmıyor |
| Kasa kapanışı | **EKSİK** | `api/prisma/schema.prisma:1497` | `closedAt` için de aynı; sayım ve Z kapanışı yok |
| Vardiya yönetimi | **MEVCUT DEĞİL** | — | — |
| Fiş yazdırma | **MEVCUT DEĞİL** | `pos/src-tauri/src/printing.rs` | Yalnız etiket baskısı var |
| Satış raporları | **KISMEN ÇALIŞIYOR** | `api/src/modules/pos/pos-reports.service.ts:126` | Özet, X ve CSV var. Ürün, kategori, KDV, kâr raporu yok; bulgu 4 ve 5 |
| *Ek:* Kasa seçimi ekranı | **TEST EDİLMEMİŞ** | `pos/src/features/pos/RegisterSelectPage.tsx` | Tek kasa varsa otomatik seçer |
| *Ek:* Windows'ta gerçek baskı | **TEST EDİLMEMİŞ** | `pos/src-tauri/src/printing_windows.rs` | Mac üzerinde kanıtlanamaz |

### Çalıştırılan testler

| Test | Sonuç |
|---|---|
| API birim testleri (pos, inventory, pricing, sales, payments, admin) | 135/135 geçti |
| POS arayüz testleri | 66/66 geçti |
| POS TypeScript denetimi | Hatasız |
| Uçtan uca testler | Çalıştırılmadı; veritabanına yazarlar |

**Kapsam boşlukları.** Uçtan uca testlerde yalnız nakit satış ve iade var (`api/test/central-products.e2e-spec.ts:508`). Gerçek veritabanında eşzamanlı POS satışı, tekrar anahtarı, veresiye, çoklu ödemeli ikinci iade ve kasiyer yetki sınırı için test bulunmadı.

---

## 3. Veritabanı modeli

### 3.1 İstenen adların şemadaki karşılığı

| İstenen | Durum |
|---|---|
| Customer | Ayrı tablo yok: `User` + `CorporateCustomer` |
| Supplier | **Yok.** Alış/satın alma modeli de yok |
| Role / Permission | `AdminRole` / `AdminPermission`, `AdminUserRole`, `AdminRolePermission` |
| Diğerleri | Aynı adla var |

### 3.2 Model analizi

Tüm birincil anahtarlar UUID; para alanları `Decimal(12,2)`.

| Model | Önemli alanlar ve ilişkiler | Tekil / indeks | Eksik alan | Bütünlük riski |
|---|---|---|---|---|
| **Product** (`:220`) | sku, barcode, name, vatRate, active, posEnabled, webEnabled → Brand, Category (Restrict) | sku, barcode, slug tekil; marka, kategori, ad indeksli | birim, paket içi adet, alış maliyeti, seri/lot takip türü, garanti süresi, varyant grubu, ek barkod | Kâr hesaplanamaz; tekil alanlara ikinci kez düz indeks konmuş (yalnız gereksiz) |
| **Category** (`:175`) | parentId ile ağaç, attributeTemplateId | slug tekil; parentId indeksli | — | Döngü veritabanında engellenmiyor |
| **Brand** (`:201`) | name, slug, active | slug tekil; name yalnız indeksli | — | Aynı ad farklı slug ile iki kez açılabilir |
| **ProductPrice** (`:438`) | type, price, validFrom/To, active → Product (Cascade) | `[productId,type,active]` indeksli | değiştiren kişi, eski fiyat | Aynı türde birden çok etkin fiyat olabilir; en yenisi seçilir |
| **CustomerPrice** (`:461`) | müşteri + ürün özel fiyat | tekil yok | — | Aynı durum |
| **Inventory** (`:392`) | quantity, reservedQuantity, minimumQuantity (tam sayı) | productId **tekil** | depo, ondalık miktar | Ürün başına tek stok; eksi stoku engelleyen DB kuralı (CHECK) yok |
| **InventoryTransaction** (`:410`) | type, önceki/yeni miktar, referenceType/Id | POS satış ve iade için kısmi tekil indeks var | lot, seri, birim maliyet | productId için yabancı anahtar yok; Inventory silinirse hareketler de silinir |
| **PosRegister** (`:1497`) | name, code, isActive, openedAt, closedAt | code tekil | oturum, açılış tutarı | Kapalı kasa kavramı uygulanmıyor |
| **PosSale** (`:1515`) | saleNumber, kasa, kasiyer, müşteri, toplamlar, idempotencyKey, iptal alanları | saleNumber, idempotencyKey tekil; tarih, kasa, kullanıcı, durum indeksli | oturum, vade tarihi, indirim nedeni/onaylayan | Şema yorumu `subtotal` için KDV dahil diyor; kod KDV hariç toplam yazıyor |
| **PosSaleItem** (`:1559`) | ad, sku, fiyat, indirim, KDV anlık kopyası | tekil yok | liste fiyatı, fiyat türü, seri/lot, maliyet | Ürün silinse de kayıt kalır (SetNull) – iyi |
| **PosPayment** (`:1587`) | method, amount, status, referenceNumber | tekil yok | alınan para, para üstü, banka/POS cihazı | Satış silinirse ödeme de silinir (Cascade) |
| **PosReturn / Item / Payment** (`:1613`) | tutar, neden, not, idempotencyKey | idempotencyKey tekil | iade yapılan kasa/oturum, stok durumu | Para hangi çekmeceden çıktı bilinmiyor |
| **User** (`:33`) | e-posta **zorunlu ve tekil**, telefon, tür, durum | email tekil | müşteri kodu, doğum tarihi | Müşteri ve personel aynı tabloda; e-postasız müşteriye yer tutucu adres yazılıyor |
| **CorporateCustomer** (`:80`) | ünvan, vergi no, allowCredit, creditLimit, vade | userId tekil | — | Veresiye izni yalnız burada; bireysel müşteride yok |
| **AdminUser/Role/Permission** (`:116`) | çoktan çoğa rol ve izin | kod bazlı | rol başına indirim sınırı | Rol kodu enum; yeni rol migration gerektirir |
| **AccountTransaction** (`:826`) | type, amount, balanceAfter, reference, referenceType/Id | reference **tekil** | vade, kasa oturumu | POS bağlantısı metin referansla; yabancı anahtar yok |
| **AuditLog** (`:1267`) | adminUserId, action, entity, metadata | tekil yok | IP, cihaz | Kullanıcıya yabancı anahtar yok; kayıt hatası yalnız uyarı yazar |
| **Sale / SaleItem** (`:1312`) | Panel tezgâh satışı, iptal alanları | saleNumber tekil | — | İkinci bir mağaza satış yolu |
| **Invoice** (`:1404`) | saleId → Sale, kalıcı anahtar | etkin saleId tekil | **posSaleId** | POS satışı faturalanamıyor |
| **Payment / BankTransferNotification** (`:735`, `:788`) | Web siparişi ödemeleri | idempotencyKey tekil | — | POS tahsilatları bu raporlara girmez |

### 3.3 Enum değerleri

| Enum | Değerler |
|---|---|
| PosSaleStatus | COMPLETED, CANCELLED, REFUNDED |
| PosPaymentMethod | CASH, CARD, BANK_TRANSFER, ON_ACCOUNT |
| PosPaymentStatus | COMPLETED, PENDING, FAILED, REFUNDED |
| InventoryTransactionType | STOCK_IN, STOCK_OUT, ADJUSTMENT, RESERVATION, RELEASE, SALE, RETURN |
| PriceType | RETAIL, CAMPAIGN, WHOLESALE, CORPORATE |
| AccountTransactionType | SALE, PAYMENT, REFUND, ADJUSTMENT |
| UserType / UserStatus | INDIVIDUAL, CORPORATE / ACTIVE, INACTIVE, BLOCKED |
| AdminRoleCode | SUPER_ADMIN, PRODUCT_MANAGER, ORDER_MANAGER, STOCK_MANAGER, CUSTOMER_MANAGER, ACCOUNTING, POS_CASHIER |

`PosSaleStatus` kısmi iadeyi ayırmaz: kısmen iade edilen satış COMPLETED kalır. Kısmi durum iade kayıtlarından türetilebilir; yeni enum değeri şart değildir.

### 3.4 Genişletme ilkesi

Önce mevcut tabloya boş geçilebilir alan eklenir. Yeni tablo yalnız karşılığı olmayan kavram için açılır:

| Kavram | Öneri |
|---|---|
| Müşteri, rol, satış, ödeme, iade, cari | Mevcut tablolar genişletilir |
| Kasa oturumu/vardiya | Yeni `PosSession`; `PosRegister` tek satır olduğu için geçmiş tutamaz |
| Kasa giriş/çıkışı | Yeni `PosCashMovement` |
| Bekleyen satış | Yeni `PosHeldSale` (sepet JSON'u); `PosSale`'e yazılırsa raporlar ve numaralar kirlenir |
| Ek barkod / paket barkodu | Yeni `ProductBarcode` (çarpanlı) |
| Seri, lot, servis | Yeni `ProductSerial`, `InventoryLot`, `ServiceRecord` |
| Depo, tedarikçi | Yeni `Warehouse`, `Supplier`; Faz 6'da |

---

## 4. Satış motoru

### 4.1 Soru – cevap

1. **Ürün sepete nasıl eklenir?** Barkod/arama tek sonuç verirse doğrudan, çok sonuç verirse seçimle eklenir; aynı ürün miktarı artırır (`pos/src/store/pos-store.ts:67`). Fiyatsız ürün eklenmez.
2. **Fiyat hangi servisten gelir?** `PriceService.resolvePrice` (`api/src/modules/pricing/pricing.service.ts:60`). Sıra: müşteri özel fiyatı → kurumsal → toptan (yalnız kurumsal müşteri) → kampanya → perakende.
3. **İndirim nerede hesaplanır?** Ekranda tahmin, kesin hesap sunucuda. `pos.discount` izni gerekir; toplam indirim brütün %50'sini aşamaz (`api/src/modules/pos/pos.service.ts:58`). Sepet indirimi satırlara orantılı dağıtılır.
4. **KDV nasıl hesaplanır?** Satır toplamı KDV dahil kabul edilir, içinden oran ayrılır (`:400`, indirim sonrası `:679`).
5. **Satış hangi API ile tamamlanır?** `POST /api/v1/pos/sales`, `pos.sell` izni, `Idempotency-Key` başlığı (bugün isteğe bağlı).
6. **Satış ve kalem kaydı?** Aynı işlemde `PosSale` + `PosSaleItem`; ad, kod, fiyat ve KDV kopyalanır (`:484`).
7. **Ödeme kaydı?** Aynı işlemde `PosPayment`, doğrudan COMPLETED. Toplam, satış tutarına eşit olmalı.
8. **Stok ne zaman düşer?** Satış kaydından hemen sonra, aynı işlemde (`:527`).
9. **Cari hareket ne zaman?** Stoktan sonra, aynı işlemde ve yalnız müşteri seçiliyse: bir borç, veresiye olmayan her ödeme için bir alacak (`:559`, `:577`).
10. **İptalde ne olur?** POS satışı iptal edilemez; kod yok. Panel tezgâh satışında iptal var (`api/src/modules/sales/sales.service.ts:324`).
11. **İadede stok?** İade edilen miktar her zaman satılabilir stoğa eklenir (`api/src/modules/pos/pos-return.service.ts:212`).
12. **Aynı satışın iki kez tamamlanması engelleniyor mu?** Aynı anahtar gelirse evet: ön kontrol, işlem içi kontrol ve tekil kısıt var. Ancak ekran her denemede yeni anahtar ürettiği için ağ kesintisi sonrası tekrar denemede **hayır**.
13. **Eşzamanlı satışta stok tutarlı mı?** Evet, koda göre: stok satırı `FOR UPDATE` ile kilitlenir, yeterlilik kilit altında bakılır (`api/src/modules/inventory/inventory.service.ts:540`, `:732`). Gerçek veritabanında eşzamanlı POS testi yok.

### 4.2 Akış

```mermaid
sequenceDiagram
  actor K as Kasiyer
  participant UI as POS ekranı
  participant API as PosService
  participant F as PriceService
  participant DB as PostgreSQL
  participant S as InventoryService
  participant C as AccountingService
  participant L as AuditService

  K->>UI: Barkod okutur
  UI->>API: GET /pos/products/lookup
  API->>F: resolvePricesForProducts
  F-->>API: Geçerli fiyatlar
  API-->>UI: Ürün, fiyat, stok
  K->>UI: Ödemeyi onaylar
  UI->>API: POST /pos/sales + Idempotency-Key
  API->>DB: Anahtar daha önce kullanıldı mı
  alt Anahtar kayıtlı
    API-->>UI: Mevcut satış
  else Yeni satış
    API->>API: Kasa, müşteri, ürün denetimi
    API->>F: resolvePrice, her ürün için
    API->>API: İndirim, KDV, ödeme toplamı denetimi
    rect rgb(235, 244, 248)
      Note over API,C: Tek veritabanı işlemi
      API->>DB: Satış numarası, satır kilidi
      API->>DB: PosSale, PosSaleItem, PosPayment
      loop Her kalem
        API->>S: sellAvailableInTransaction
        S->>DB: Stok satırını kilitle
        S->>DB: Stok düş, hareket yaz
      end
      opt Müşteri seçili
        API->>C: Veresiye varsa limit denetimi
        API->>C: SALE borç, PAYMENT alacak
        C->>DB: AccountTransaction
      end
    end
    API->>L: POS_SALE_CREATED, işlem dışında
    API-->>UI: Satış numarası ve toplam
  end
```

### 4.3 Doğrulanan hesap hataları

Servislerin hesap fonksiyonları veritabanı olmadan çağrıldı:

| Deneme | Sonuç |
|---|---|
| 50 + 50 iki kart ödemesi, 50 iade edilmiş, kalan 50 iade isteniyor | Reddedildi: "İade tutarı orijinal ödeme kalanını aşıyor" |
| Tek kart 100, 50 iade edilmiş, kalan 50 | Kabul edildi |
| 40 satır × 10,01 + 1 satır × 0,01; sepet indirimi 3,33 | Son satır **−0,12** |

İlk hatada yöntem bazındaki iade her ödemeden ayrı ayrı düşülüyor. Aynı nedenle ilk 50'lik iadeden sonra iki kart ödemesi de REFUNDED işaretlenir (`api/src/modules/pos/pos-return.service.ts:257`). Üçüncü satır nadir bir durumdur; satış toplamı doğru kalır, satır ve KDV dağılımı bozulur.

---

## 5. Ödeme ve cari sistemi

**Cari defter.** Bakiye = (SALE + REFUND + ADJUSTMENT) − PAYMENT. Her kayıt tekil `reference` taşır; müşteri satırı kilitlenerek bakiye yazılır (`api/src/modules/payments/accounting.service.ts:60`).

| Olay | Kayıt |
|---|---|
| Müşterili POS satışı | `SALE:POS:{satış}` borç |
| Nakit/kart/havale | `PAYMENT:POS:{ödeme}` alacak |
| Veresiye | Ek kayıt yok; borç açık kalır |
| İade | `REVERSAL:POS_RETURN:{iade}` alacak |
| Para iadesi | `REFUND:POS:{iade ödemesi}` borç |

**Boşluklar**

- **Tahsilat.** POS'tan eski borç tahsil edilemez. Paneldeki `POST /admin/accounting/manual` `accounting.create` ister; kasiyerde yoktur. Ödeme yöntemi ve kasa bilgisi de tutmaz, bu yüzden kasaya yansımaz.
- **Vade.** Geciken borç yalnız web siparişlerinden hesaplanıyor (`:199`, `:761`); veresiye POS satışları vade raporuna girmez.
- **Finans raporları.** "Satış" ve "tahsilat" raporları yalnız web siparişi ve havale bildirimine bakar (`:682`).
- **Kredi limiti.** Limit, müşteri kilidi alınmadan okunur (`:218`). Aynı anda web siparişi ve POS veresiyesi limiti birlikte aşabilir (olası). Uyarı yalnız hata olarak, İngilizce gelir.
- **Kart.** Banka POS cihazı bağlantısı yok; "Kart" yalnız kasiyerin beyanıdır.

---

## 6. Stok sistemi

- Ürün başına bir `Inventory`; satılabilir = miktar − rezerve. Web siparişi rezerve eder, POS doğrudan düşer.
- Satış yetersiz stokta 409 döner; elle azaltma sıfırın veya rezervenin altına inemez.
- Her değişiklik önceki ve yeni miktarla hareket kaydı bırakır.
- POS satış/iade hareketinin tekrarı hem kodda hem kısmi tekil indekste engellenir.

**Boşluklar:** çok depo, transfer, sayım oturumu, tedarikçi ve alış, maliyet, ondalık birim, lot ve seri yok. Hasarlı iade de satılabilir stoğa döner. Çevrimdışı liste 5 dakikada bir yenilendiğinden ekrandaki stok eski olabilir; son söz sunucudadır.

---

## 7. Medikal ürün gereksinimleri

Bugün bu bilgiler yalnız serbest teknik özellik (`ProductAttribute`) olarak yazılabilir. Bu alanlar **ürün tanımı** içindir; tek tek cihaz, lot veya müşteri kaydı tutamaz.

| Grup | İhtiyaç | Bugün | Entegrasyon önerisi |
|---|---|---|---|
| İşitme cihazı | Seri no | Yok | `ProductSerial`: ürün, seri (ürün içinde tekil), durum, satış kalemi |
| | Sağ/sol kulak | Yok | Satılan seri üzerinde `side` (LEFT/RIGHT). Ürün değil satış bilgisidir |
| | Garanti | Yok | `Product.warrantyMonths` + seride başlangıç/bitiş |
| | Müşteri cihaz geçmişi | Yok | Seri → satış → müşteri; müşteri ekranında liste |
| Medikal cihaz | Seri, garanti | Yok | Aynı yapı |
| | Teslimat, kurulum, servis | Yok | Tek `ServiceRecord`: tür (DELIVERY/INSTALLATION/REPAIR), durum, tarih, seri, müşteri, not |
| Sarf | Lot, SKT | Yok | `InventoryLot`: ürün, lot, SKT, miktar. Satışta önce en yakın SKT önerilir |
| | Paket miktarı, birim | Yok | `Product.unit` + `ProductBarcode.multiplier`; stok daima temel birimde tam sayı |
| Ortopedik | Beden, ölçü, renk | Yalnız özellik metni | Her beden ayrı `Product` (kendi kodu, barkodu, stoğu); `variantGroupId` ile ekranda gruplanır |

**Kritik kural.** `Inventory.quantity` tek gerçek stok kalır. Lot ve seri adetleri aynı veritabanı işleminde güncellenir ve toplamın tutarlılığı test edilir.

`Product.trackingType` (NONE / LOT / SERIAL) varsayılanı NONE olmalı; mevcut ürünler etkilenmeden çalışmaya devam eder.

**Hukuki teyit gerekir (bu fazda araştırılmadı):** Tıbbi cihazlarda Ürün Takip Sistemi (ÜTS) bildirimi, hijyenik ürünlerde iade sınırı, işitme cihazı satış yetkisi, SGK işlemleri ve işitme/sağlık bilgisinin KVKK kapsamında özel nitelikli veri sayılması. Faz 5 tasarımı bu cevaplara bağlıdır.

---

## 8. Güvenlik ve veri tutarlılığı

### 8.1 Riskler

| Risk | Mevcut durum | Öneri |
|---|---|---|
| Mükerrer satış | Aynı anahtarda engelli; ekran her denemede yeni anahtar üretir; anahtar isteğe bağlı | Anahtar sepetle birlikte oluşsun, satış bitene veya sepet değişene kadar aynı kalsın. Aynı anahtar farklı içerikle gelirse 409 |
| Mükerrer tahsilat | Satış içi ödemeler satışla atomik. Elle cari kaydında rastgele kimlik üretildiği için çift tıklama iki kayıt yazar | Cari tahsilat ucunda zorunlu tekrar anahtarı |
| Eşzamanlı stok düşümü | Satır kilidi var. Sepet satırları stokta sabit sırada kilitlenmez; başka işlemlerle kilitlenme (deadlock) olası | Ürün kimliğine göre sıralı kilit + gerçek veritabanı testi |
| Negatif stok | Kod engelliyor; veritabanında CHECK yok | Canlı veri denetlendikten sonra `quantity >= 0` ve `reserved <= quantity` kısıtı |
| Yanlış iade | Satış satırına bağlı; fazla iade engelli. Neden zorunlu değil, süre sınırı yok | Zorunlu neden, stok durumu seçimi, süre aşımında yönetici onayı |
| Mükerrer iade | Satış kilidi + kalan miktar denetimi; aynı miktar kalmışsa yeni anahtarlı tekrar ikinci kısmi iade yazabilir | İade penceresi açıldığında tek anahtar |
| Kasa farkı | Ölçülemiyor: açılış tutarı, sayım, giriş/çıkış ve iade kasası yok | `PosSession` + `PosCashMovement`; beklenen nakit sunucuda hesaplanır |
| Yetkisiz indirim | İzin sunucuda denetleniyor; tek sınır herkese %50 | Rol bazlı sınır; aşımda yönetici onayı ve neden |
| Yetkisiz fiyat değiştirme | Mümkün değil | Özellik eklenirse `pos.price_override`, neden ve liste fiyatı kaydı |
| Satış geçmişinin değiştirilmesi | Değiştirme/silme ucu yok – iyi. Veritabanı düzeyinde satış silinirse kalem ve ödemeler de silinir | İptal/iade daima yeni kayıt; Cascade yerine Restrict değerlendirilsin |
| Yetki dışı görüntüleme | Satış listesi kasiyere sınırlı; `/pos/sales/:id`, `/by-number` ve raporlar değil | Aynı kapsam kuralı her okuma ucuna. İade için arama ayrıca tanımlanmalı |
| Veri kaybı | Sepet bellekte. `scripts/backup.sh` ve `scripts/restore-test.sh` var; canlıda çalıştığı doğrulanmadı | Sepeti yerelde sakla; yedek geri yükleme denemesini belgele |
| Oturum güvenliği | Masaüstünde erişim ve yenileme anahtarı `localStorage` içinde (`pos/src/api/client.ts:11`) | Ortak bilgisayarda kısa oturum ve kasiyer değiştirme; güvenli depolama Faz 8'de değerlendirilsin |

### 8.2 Altyapı değerlendirmesi

- **Transaction – iyi.** Satış, stok ve cari tek işlemde. Fiyat ise işlemden önce okunur; milisaniyelik fiyat değişimi riski düşüktür.
- **Idempotency – sunucuda iyi, ekranda hatalı.**
- **Audit log – zayıf.** Kayıt işlem dışında yazılır ve hata yutulur (`api/src/modules/audit/audit.service.ts`). İptal, fiyat değişikliği ve kasa kapanışı gibi olaylar aynı işlemde yazılmalı.
- **RBAC – iyi temel.** İzinler sunucuda. POS izinleri: `pos.read`, `pos.sell`, `pos.discount`, `pos.refund`, `pos.register`. Önerilen ekler: `pos.cancel`, `pos.price_override`, `pos.discount_override`, `pos.session`, `pos.collect`.

---

## 9. Eksik fonksiyonlar

### 9.1 AKINSOFT WOLVOX ile karşılaştırma

WOLVOX bilgisi üreticinin herkese açık tanıtım sayfalarının arama özetlerinden alındı; program kurulup denenmedi. Özellikler sürüme ve pakete göre değişebilir.

| Alan | WOLVOX'ta tanıtılan | MedikalSite | Karar |
|---|---|---|---|
| Hızlı satış ekranı | Dokunmatik destekli [1] | Var, iki sütun | Yenilenmeli (Faz 2) |
| Barkod | Barkodlu satış ürünü [1] | Var, tek barkod | Çoklu/paket barkod gerekli |
| Ürün kataloğu | Aynı ürünün miktarını birleştirme [2] | Var | Görsel kart ve kategori ağacı gerekli |
| Müşteri ve cari | Kayıtsız "genel müşteri"ye satış [2]; cari takibi [3] | İkisi de var | Tahsilat ve bireysel veresiye kararı |
| Çoklu ödeme | Kaynaklarda doğrulanamadı | Var | Para üstü ve referans no eklenmeli |
| Kasa | Gün sonu alma [2] | Yok | Gerekli |
| Vardiya | Vardiya sistemi [2] | Yok | Gerekli; tek kasiyerde sade kalmalı |
| Satış bekletme | Beklet ve geri çağır [2] | Yok | Gerekli |
| İade ve değişim | Kaynaklarda doğrulanamadı | İade var | Değişim gerekli |
| Stok | Seri no, SKT, depo ve transfer [3] | Tek depo | Seri/lot öncelikli; çok depo ihtiyaca bağlı |
| Raporlama | Kapsam ayrıntısı doğrulanamadı | Temel | Ürün, KDV, kâr, kasa farkı |
| Kullanıcı yetkileri | Şube bazlı sınırlama; eski tarihe kayıt engeli [3] | İzin sistemi var | Kapanmış kasa gününe yazma engeli |

Kaynaklar: [1] [WOLVOX Hızlı Satış sayfası](https://akinsoft.com/program/akinsoft-wolvox-hizli-satis-programi--wwh9) · [2] Süpermarket kataloğu [v4](https://www.akinsoft.com.tr/programlar/e-katalog/pdf/supermarket_v4.pdf), [v5](https://www.akinsoft.com.tr/programlar/e-katalog/pdf/supermarket_v5.pdf) · [3] ERP kataloğu [v4](https://www.akinsoft.com.tr/programlar/e-katalog/pdf/erp_v4.pdf), [v6](https://www.akinsoft.com.tr/programlar/e-katalog/pdf/erp_v6.pdf?v=2c7dd411), [seri/lot](https://www.akinsoft.com.tr/programlar/e-katalog/pdf/servis-seri%20lot_v4.pdf)

[2] ve [3] içinde bilginin hangi sürüm sayfasında geçtiği tek tek doğrulanmadı.

### 9.2 Öncelik

| Öncelik | Fonksiyon |
|---|---|
| Zorunlu | Mükerrer satış düzeltmesi, kasa açılış/kapanış, fiş/mali belge çözümü, satış bekletme, iptal, miktar girişi, para üstü |
| Yüksek | Cari tahsilat, değişim, seri no, lot/SKT, garanti, ürün indirimi, satış geçmişi |
| Orta | Fiyat değiştirme, favoriler, paket barkodu, varyant gruplama, servis, KDV ve kâr raporu |
| İhtiyaca bağlı | Çok depo, tedarikçi/alış, banka POS cihazı, müşteri ekranı |

---

## 10. Yeni POS ekranı mimarisi

### 10.1 Yerleşim

WOLVOX'un tasarımı örnek alınmadı. Farklılaşma fikri: market hızı yerine **danışmanlı medikal satış**. Ürün seçilince o ürüne gereken bilgi (seri, kulak tarafı, lot/SKT, beden) satırın içinde istenir; eksikse ödeme butonu nedenini söyler.

```text
┌ Kasa · Vardiya · Kasiyer ──────────── Bağlantı · Bekleyen (2) ┐
│ SOL: SEPET        │ ORTA: ÜRÜN            │ SAĞ: İŞLEM        │
│ Ürün   2  ₺…      │ [Barkod / ara      ]  │ Müşteri + bakiye  │
│  Seri: …  Sağ     │ Kategori › Alt kategori│ Cihaz geçmişi     │
│ Ürün  10  ₺…      │ Favoriler | Son satılan│ Ödeme             │
│  Lot · SKT        │ ┌────┐ ┌────┐ ┌────┐  │ [SATIŞI TAMAMLA]  │
│ İndirim           │ │kart│ │kart│ │kart│  │ Beklet | Bekleyen │
│ KDV               │ └────┘ └────┘ └────┘  │ İade | Değişim    │
│ GENEL TOPLAM      │                       │ Satış geçmişi     │
└───────────────────┴───────────────────────┴───────────────────┘
```

Dar ekranda (dikey tablet) orta alan üstte, sepet altta; sağ alan alttan açılan panel olur. Mevcut F2–F12 kısayolları korunur.

### 10.2 Bileşenler

| Alan | Bileşen | Kaynak |
|---|---|---|
| Sol | `CartPanel` | Genişlet: miktar girişi, satır indirimi, KDV, yüzde indirim |
| Sol | `CartLineDetails` | Yeni: seri, taraf, lot |
| Orta | `BarcodeInput`, `ProductSearch`, `ProductPickModal` | Koru |
| Orta | `CategoryNav`, `ProductGrid` | Yeni |
| Sağ | `CustomerModal`, `PaymentModal`, `ReturnModal`, `DiscountModal` | Genişlet |
| Sağ | `HeldSales`, `SaleHistory`, `SessionPanel` | Yeni |
| Ortak | `pos-store.ts`, `catalog-store.ts` | Genişlet: tekrar anahtarı ve sepet saklama |

**Sayfalar:** giriş → kasa seçimi → (Faz 4) kasa açılışı → satış. Ayrı yönlendirme kütüphanesi gerekmez; `pos/src/App.tsx` ekran durumu yeterli.

**Servisler:** `PosService` satışta kalır. Yeni `PosSessionService` (Faz 4) ve `PosHeldSaleService` (Faz 4) aynı modüle eklenir. Arayüzde `pos/src/api/pos.ts` genişletilir.

**Favoriler ve son satılanlar:** favoriler kasa bilgisayarında saklanabilir; tablo gerekmez. Son satılanlar mevcut satış kalemlerinden okunur.

---

## 11. API tasarımı

### 11.1 Mevcut uçlar

| Uç | İzin |
|---|---|
| `GET /pos/registers` | pos.read |
| `GET /pos/products/lookup`, `GET /pos/products/catalog` | pos.sell |
| `POST /pos/sales` | pos.sell |
| `GET /pos/sales/:id`, `GET /pos/sales/by-number/:saleNumber` | pos.read |
| `POST /pos/sales/:id/returns` | pos.refund |
| `GET/POST/PATCH /admin/pos/registers` | pos.read / pos.register |
| `GET /admin/pos/cashiers`, `GET /admin/pos/sales`, `GET /admin/pos/sales/:id` | pos.read |
| `POST /admin/pos/sales/:id/returns` | pos.refund |
| `GET /admin/pos/reports/summary`, `/x`, `/export.csv` | pos.read |

### 11.2 Önerilen uçlar

| Uç | Faz | İzin |
|---|---|---|
| `GET /pos/sales?limit&cursor` (kendi satışları) | 2 | pos.read |
| `GET /pos/products/recent` | 2 | pos.sell |
| `GET /pos/products/lookup` içinde alt kategori kapsamı | 2 | pos.sell |
| `POST /pos/customers/:id/collections` | 3 | pos.collect |
| `POST /pos/sessions/open`, `POST /pos/sessions/:id/close`, `GET /pos/sessions/current` | 4 | pos.session |
| `POST /pos/sessions/:id/cash-movements` | 4 | pos.session |
| `GET/POST/DELETE /pos/held-sales` | 4 | pos.sell |
| `POST /pos/sales/:id/cancel` | 4 | pos.cancel |
| `POST /pos/exchanges` | 4 | pos.refund + pos.sell |
| `GET /pos/products/:id/serials`, `/lots` | 5 | pos.sell |
| `GET /pos/customers/:id/devices` | 5 | customer.read |

**Uyumluluk kuralları.** Yeni istek alanları isteğe bağlı eklenir; mevcut yanıt alanları silinmez. API doğrulaması tanımsız alanı reddettiği için **önce API, sonra POS** yayımlanır. Masaüstünde otomatik güncelleme olmadığından eski POS sürümü yeni API ile çalışmayı sürdürmelidir; bu nedenle tekrar anahtarı ilk aşamada sunucuda zorunlu yapılmaz.

---

## 12. 8 fazlık geliştirme planı

Her faz ayrı dal ve PR olarak ilerler. Tüm şema değişiklikleri ekleyicidir: boş geçilebilir alan veya yeni tablo. Canlıya uygulama ayrıca onay ister.

### Faz 1 – Analiz ve mimari

- **Modüller:** yok. **Değişen dosya:** yalnız bu rapor. **API / Prisma:** yok.
- **Testler:** mevcut birim testleri. **Kabul:** rapor incelenir, bölüm "Faz 2 kararları" yanıtlanır.
- **Bağımlılık:** yok. **Risk:** canlı sürümün bu daldan farklı olması.

### Faz 2 – POS ekranı, arama, barkod, sepet motoru

- **Modüller:** pos arayüzü, pos API okuma uçları.
- **Dosyalar:** `pos/src/features/pos/PosPage.tsx`, `pos/src/components/CartPanel.tsx`, `pos/src/components/ProductSearch.tsx`, `pos/src/store/pos-store.ts`, `api/src/modules/pos/pos.service.ts`, `api/src/modules/pos/pos-return.service.ts`.
- **API'ler:** alt kategori kapsamı, son satılanlar, kasiyerin satış listesi; okuma uçlarında kasiyer sınırı.
- **Prisma:** yok. Paket barkodu istenirse `ProductBarcode`, ayrı PR.
- **Testler:** bulgu 1–3 ve 5 için önce başarısız olan test; sepet saklama; 50 adet girişi; klavye ve dokunmatik; eşzamanlı satış uçtan uca testi.
- **Kabul:** yanıtı kaybolan satış tekrar denendiğinde tek kayıt oluşur; yenilemede sepet durur; KDV ve indirim sunucuyla kuruşu kuruşuna aynıdır; mevcut satış ve iade testleri geçer.
- **Bağımlılık:** ekran ve tablet kararı. **Risk:** kasiyer alışkanlığının bozulması; kısayollar korunarak azaltılır.

### Faz 3 – Müşteri, cari, gelişmiş ödeme

- **Modüller:** customers, payments, pos.
- **Dosyalar:** `pos/src/components/CustomerModal.tsx`, `pos/src/components/PaymentModal.tsx`, `api/src/modules/payments/accounting.service.ts`, `api/src/modules/pos/dto/pos.dto.ts`.
- **API'ler:** cari tahsilat, POS'tan hızlı müşteri ekleme.
- **Prisma:** `PosPayment.tenderedAmount`, `PosSale.dueDate`; bireysel veresiye kabul edilirse izin/limit alanı.
- **Testler:** limit sınırı, eşzamanlı limit, tahsilat tekrarı, para üstü, çoklu ödeme.
- **Kabul:** tahsilat bakiyeyi bir kez düşürür; para üstü kasa tutarını şişirmez; veresiye POS satışı gecikme raporunda görünür.
- **Bağımlılık:** Faz 2; veresiye politikası. **Risk:** cari bakiyenin bozulması; `scripts/ledger-consistency-check.sh` ile denetlenir.

### Faz 4 – Kasa, vardiya, bekleyen satış, iade, değişim

- **Modüller:** pos, inventory, payments.
- **Dosyalar:** yeni oturum ve bekleyen satış servisleri (`api/src/modules/pos/`), `pos-return.service.ts`, `pos-reports.service.ts`, `pos/src/App.tsx`.
- **API'ler:** oturum, kasa hareketi, bekletme, iptal, değişim.
- **Prisma:** `PosSession`, `PosCashMovement`, `PosHeldSale`; `PosSale.sessionId`, `PosReturn.sessionId`, iade kaleminde stok durumu, değişim bağlantısı.
- **Testler:** kasada tek açık oturum; eşzamanlı kapanış ve satış; iptalde stok ve cari ters kaydı; değişimde fark tahsilatı.
- **Kabul:** açılış + nakit satış + nakit tahsilat + giriş − çıkış − nakit iade = beklenen nakit; kapanmış oturuma satış yazılamaz; değişim ya tamamen olur ya hiç.
- **Bağımlılık:** Faz 3; iptal ve mali belge kuralı. **Risk:** açık oturum zorunluluğunun satışı durdurması; kasa başına ayarla devreye alınır.

### Faz 5 – Seri no, lot, SKT, garanti, servis

- **Modüller:** products, inventory, pos, yeni servis modülü.
- **Dosyalar:** `api/src/modules/inventory/inventory.service.ts`, ürün formu, POS sepet satırı, müşteri detayı.
- **API'ler:** seri/lot listeleme ve giriş, müşteri cihazları, servis kaydı.
- **Prisma:** `Product.trackingType`, `unit`, `warrantyMonths`, `variantGroupId`; `ProductSerial`, `InventoryLot`, `ServiceRecord`; satılan lot bağlantısı.
- **Testler:** aynı seri iki kez satılamaz; süresi geçmiş lot satılamaz; lot toplamı stokla eşit; iadede seri geri döner.
- **Kabul:** seri numarasından müşteri, satış ve garanti bulunur; takip türü NONE olan ürünlerde akış değişmez.
- **Bağımlılık:** mevzuat teyidi; mevcut stokların seri/lot sayımı. **Risk:** eksik başlangıç verisi ve hassas sağlık verisi.

### Faz 6 – Stok ve depo

- **Modüller:** inventory, yeni satın alma.
- **Dosyalar:** `api/src/modules/inventory/`, panel stok sayfaları, içe aktarma.
- **API'ler:** sayım, transfer, tedarikçi, mal kabul.
- **Prisma:** `Supplier`, alış belgesi, maliyet; çok depo gerekirse `Warehouse` ve `Inventory` tekil anahtarının depo ile genişletilmesi.
- **Testler:** transfer iki tarafta dengeli; sayım sırasında satış; mevcut stokların varsayılan depoya taşınması.
- **Kabul:** toplam stok geçişten önce ve sonra aynı; web ve mobil stok sonucu değişmez.
- **Bağımlılık:** Faz 5. **Risk:** `productId` tekil varsayımı bütün stok kodunda geçerli; **en riskli şema değişikliği**. Tek mağazada çok depo yapılmaması önerilir.

### Faz 7 – Raporlama, yazdırma, donanım

- **Modüller:** pos raporları, invoices, Tauri yazdırma.
- **Dosyalar:** `api/src/modules/pos/pos-reports.service.ts`, `api/src/modules/invoices/`, `pos/src-tauri/src/printing.rs`.
- **API'ler:** ürün, kategori, KDV, kâr, kasa farkı raporları; POS satışından fatura.
- **Prisma:** `Invoice.posSaleId`; satış kaleminde maliyet kopyası.
- **Testler:** rapor toplamı satış kayıtlarıyla eşit; fiş baytı; gerçek Windows yazıcısında deneme.
- **Kabul:** aynı satışa iki etkin fatura kesilemez; baskı hatası satışı geri almaz.
- **Bağımlılık:** Faz 4; yazıcı modeli ve mali cihaz. **Risk:** bilgi fişinin mali belge sanılması. Yasal zorunluluk erken cevaplanırsa fiş Faz 4'e alınmalı.

### Faz 8 – Güvenlik, test, performans, production

- **Modüller:** tümü.
- **Dosyalar:** `api/test/`, iş akışları, belgeler, Tauri dağıtımı.
- **API'ler:** yeni yok. **Prisma:** CHECK kısıtları, gereksiz indekslerin temizliği.
- **Testler:** yük, eşzamanlılık, yetki matrisi, yedekten dönme, ağ kesintisi.
- **Kabul:** tüm testler geçer; geri yükleme denemesi yapılmıştır; yazılı geri dönüş planı vardır; kurulum imzalıdır.
- **Bağımlılık:** önceki fazlar. **Risk:** canlı verinin yeni kısıtlara uymaması; önce salt okunur denetim yapılır.

---

## 13. Risk analizi

| Risk | Olasılık | Etki | Önlem |
|---|---|---|---|
| Ağ kesintisinde çift satış | Orta | Yüksek | Faz 2'nin ilk işi |
| Mali belge (ÖKC/e-arşiv) süreci belirsiz | Bilinmiyor | Yüksek | Mali müşavir teyidi |
| Kasa farkının görülmemesi | Yüksek | Yüksek | Faz 4 |
| Canlı sürümün bu koddan eski olması | Yüksek | Orta | Faz 2 yayını öncesi sürüm ve migration karşılaştırması |
| Lot/serinin stok toplamından kopması | Orta | Yüksek | Aynı işlem + tutarlılık testi |
| Çok depo geçişi | Düşük | Çok yüksek | İhtiyaç yoksa yapma |
| İki mağaza satış yolunun (`PosSale`, `Sale`) ayrı kalması | Yüksek | Orta | POS'u ana yol yap; eskisini okunur bırak |
| Eski Windows POS sürümü | Orta | Orta | Geriye uyumlu API |
| İnternet yokken satış yapılamaması | Orta | Orta | Yedek internet; çevrimdışı satış ayrıca kararlaştırılmalı |
| Sağlık verisi | Orta | Yüksek | En az veri, sınırlı erişim, hukuki teyit |

---

## 14. Teknik öneriler

1. Satış çekirdeğini koru; yeni akışlar mevcut stok ve cari servislerini çağırsın.
2. Üç hesap/tekrar hatasını (bulgu 1–3) yeni ekrandan önce, testleriyle düzelt.
3. Beklenen nakdi ekranda değil sunucuda hesapla; kapanışı değişmez kayıt yap.
4. İptali "aynı oturumda, mali belge yoksa" ile sınırla; sonrası iade olsun.
5. Değişimi yeni hesap motoru olarak değil, tek işlemde iade + satış olarak kur.
6. Varyantı ayrı ürün + grup olarak tut; stok, fiyat ve barkod kodu değişmeden çalışır.
7. Çevrimdışı satışı şimdilik ekleme; stok ve limit çakışması getirir.
8. Yeni bağımlılık ekleme; mevcut kütüphaneler planlanan ekran için yeterli.
9. `docs/` içindeki eski marka adlarını ve `subtotal` açıklamasını ilgili fazda düzelt.

---

## Faz 2'ye geçmek için gereken kararlar

| # | Karar | Öneri |
|---|---|---|
| 1 | Ekran yönü ve cihaz: yatay Windows, tablet veya ikisi | İkisi; yatay ekran öncelikli |
| 2 | Bulgu 1, 2, 3 ve 5 Faz 2'nin ilk PR'ı olsun mu | Evet |
| 3 | Kasiyer başkasının satışını iade için açabilsin mi | Tam satış numarasıyla evet, listede hayır |
| 4 | Kasiyer ürün indirimi yapabilsin mi, sınır yüzde kaç | Sınırı işletme belirlemeli |
| 5 | Yenilemede sepet saklansın mı; ne zaman silinsin | Saklansın; çıkışta silinsin |
| 6 | Favoriler kasa bazında mı, tüm mağazada ortak mı | Kasa bazında |
| 7 | Paket/koli barkodu Faz 2'de gerekli mi | Kullanılıyorsa evet |

**Sonraki fazlar için erken cevap gerekenler:** bireysel müşteriye veresiye; iade süresi ve hijyenik ürünler; mevcut ÖKC/banka POS cihazı modeli; fiş yazıcısı modeli; mağaza/depo sayısı; ÜTS, SGK ve işitme cihazı yükümlülükleri; panel "Satışlar" ekranının kullanılıp kullanılmadığı.

## Açık riskler

- Çift satış, aynı yöntemle çoklu ödemede iade ve indirim yuvarlama hataları kodda duruyor.
- Kasa mutabakatı yapılamıyor; kasiyer kapsamı rapor ve tekil satış uçlarında uygulanmıyor.
- Canlı veritabanı, canlı sürüm, yedekler ve gerçek donanım incelenmedi.
- Uçtan uca ve eşzamanlılık testleri bu fazda çalıştırılmadı.
- Mevzuat konuları araştırılmadı; uzman teyidi gerekir.

**Faz 2 başlatılmadı.**
