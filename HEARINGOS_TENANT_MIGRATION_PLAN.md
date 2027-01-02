# HearingOS – Tenant Migration Planı (SAAS-01)

Tarih: 2 Ocak 2027 · Kaynak: [schema.prisma](api/prisma/schema.prisma), commit edilmemiş Faz 5 (CRM) dahil
Mimari ve gerekçeler: [HEARINGOS_SAAS_ARCHITECTURE.md](HEARINGOS_SAAS_ARCHITECTURE.md)

**Bu belge plandır. Hiçbir migration yazılmadı veya çalıştırılmadı.**

## 1. Hedef ve kapsam

Anamur Medikal ilk tenant olur. Mevcut her satır ona bağlanır; satır silinmez, kimlikler ve belge numaraları değişmez.

| | Sayı |
|---|---|
| Toplam model | 91 |
| `tenantId` alan model | **88** (Ek A) |
| Global kalan model | 3: `AdminRole`, `AdminPermission`, `AdminRolePermission` |
| Birleşik hale gelen foreign key | 118 (Ek B) |
| Bunlardan `SET NULL` olan | 22 |
| `tenants` tablosuna yeni foreign key | 88 |
| Yeni `(tenantId, id)` unique | 34 |
| Tenant kapsamına alınan iş anahtarı | 45 |
| Birebir ilişki için eklenen unique | 11 |
| Birincil anahtarı değişen tablo | 3: `order_`, `sale_` ve `pos_sale_number_sequences` |
| Emekliye ayrılan tablo | 1: `crm_settings` (alanları taşınır) |
| Tenant sayacına geçen numara | 7 |

Üç RBAC tablosu global kalır, çünkü içerikleri koddan gelen sabit katalogdur ve hiçbir ekran değiştirmez. Kullanıcıyı role bağlayan `admin_users` ve `admin_user_roles` tenant'a aittir.

## 2. Ön koşullar

1. **Faz 5 tamamlanıp `main`'e birleşmeli.** Şema bu çalışma sırasında hâlâ değişiyordu. Birleşince Ek A ve Ek B yeniden üretilmeli.
2. Migration klasör adları `20270103110000`'dan büyük bir zaman damgasıyla başlamalı. Mevcut adlar bugünün tarihinden ileridedir; `prisma migrate dev` bugünün tarihini verirse yeni migration yanlış sıraya girer.
3. `hos_app` rolü oluşturulmuş ve uygulama ona geçmiş olmalı (Sürüm 0).
4. [deploy-production.sh](scripts/deploy-production.sh) migration'dan önce yedek almıyor. Yedek adımı eklenmeli, yedek dosyası başka bir konteynere geri yüklenerek denenmeli.
5. Plan, production yedeğinin kişisel verileri maskelenmiş bir kopyasında baştan sona prova edilmeli. Süreler ve kilitler oradan ölçülür; bugün veri hacmi bilinmiyor.

Hacim ölçümü:

```sql
SELECT relname, n_live_tup, pg_size_pretty(pg_total_relation_size(relid))
FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC;
```

## 3. Sürüm sırası

Genişlet → geçir → daralt. Her sürüm ayrı deploy edilir ve bir öncekine dönülebilir.

| Sürüm | Veritabanı | Kod | Geri dönüş |
|---|---|---|---|
| **0** Rol ayrımı | `hos_app` rolü, yetkileri ve sonraki tablolar için `ALTER DEFAULT PRIVILEGES` | API `hos_app` ile, migration mevcut kullanıcıyla bağlanır | `DATABASE_URL` eski değere |
| **1** Genişlet | M1, M2, M3 | Değişmez | Gerekmez; eski kod yeni kolonları görmez |
| **2** Geçir | `crm_settings` değerlerinin kopyası | Bağlam, Prisma sarmalayıcı, birleşik anahtarlar | Önceki imaj |
| **3** Zorla | M4, M5, M6 | Aynı | §8'deki geri alma betiği |
| **4** Daralt | M7 | Aynı | Yedek |

Sürüm 1–3 arasında tek tenant vardır. Bu sayede her adım, veri yanlışlığı riski olmadan gözlenebilir.

## 4. Migration adımları

Her migration `SET lock_timeout = '5s';` ile başlar. Kilit alamazsa POS'u bekletmek yerine hata verir ve yeniden denenir. Mağaza kapalıyken çalıştırılır.

### M1 – Platform tabloları ve Anamur

`tenants`, `tenant_domains`, `tenant_branding`, `tenant_settings`, `tenant_counters`, `modules`, `subscription_plans`, `subscriptions`, `tenant_modules`, `license_audit_logs`, `platform_users`, `platform_audit_logs`, `tenant_usage_daily` oluşturulur. `app_tenant_id()`, `app_next_number()` ve `app_resolve_host()` eklenir.

```sql
INSERT INTO tenants (id, slug, name, status, "updatedAt")
VALUES ('00000000-0000-4000-8000-0000000000a1', 'anamur', 'Anamur Medikal', 'ACTIVE', now());
```

Domain kayıtları mimari belgesi §5'teki tablodan gelir. Anamur'a bütün modüller süresiz verilir. Branding bugünkü renklerle dolar. `crm_settings` içindeki ad ve `autoTasks`, yeni tabloları okuyan kodla birlikte Sürüm 2'de kopyalanır; M1'de kopyalansaydı arada yapılan değişiklik kaybolurdu.

Ortam değişkenlerindeki ayarlar (`SITE_*`, `BANK_TRANSFER_*`, `RESEND_*`, `KOLAYBI_*`) SQL'e **yazılmaz**; gizli bilgi git'e girerdi. SAAS-06'da tek seferlik bir CLI komutu ortamdan okuyup şifreleyerek kaydeder.

### M2 – `tenantId` kolonu

```sql
ALTER TABLE pos_sales
  ADD COLUMN "tenantId" uuid NOT NULL DEFAULT '00000000-0000-4000-8000-0000000000a1';
ALTER TABLE pos_sales ADD CONSTRAINT "pos_sales_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES tenants(id) ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
```

Aynısı 88 tabloya uygulanır. Sabit varsayılan bilinçli bir seçimdir:

- PostgreSQL mevcut satırları yeniden yazmaz; değer katalogda tutulur. 200.000 satırda 0,6 ms ölçüldü.
- **Ayrı bir `UPDATE` adımı yoktur.** `supplier_transactions` üzerindeki salt ekleme tetikleyicisi UPDATE'i reddeder; klasik "nullable ekle, doldur, NOT NULL yap" yolu orada hata verir. Tetikleyiciyi geçici kapatmaya gerek kalmaz.
- Sürüm 1'de çalışan eski kod `tenantId` göndermez, kayıtları doğru biçimde Anamur'a düşer.

Ardından ayrı bir migration'da her kısıt `VALIDATE CONSTRAINT` edilir; bu adım yazmayı engellemez.

### M3 – Yeni unique ve index'ler

- 34 üst tabloya `UNIQUE ("tenantId", id)`.
- Ek A'daki birleşik unique'ler **eskilerinin yanına** eklenir. Eskiler durduğu sürece eski kodun `upsert` çağrıları da çalışır.
- FK kolonlarına `("tenantId", "xId")` index'leri, liste ekranlarına `("tenantId", "createdAt")`.
- Üç `*_number_sequences` tablosuna `UNIQUE ("tenantId", "dateKey")`. Sürüm 2'deki `upsert` buna dayanır; eski birincil anahtar M7'ye kadar yanında durur.
- Kısmi unique'ler (Ek C).

`CREATE INDEX` tabloya yazmayı durdurur. Prova ölçümü uzunsa ilgili index, tek komutluk ayrı bir migration'da `CREATE INDEX CONCURRENTLY` ile kurulur. Bu komut işlem bloğunda çalışmadığı için dosyada başka komut olamaz.

### M4 – Birleşik foreign key'ler

Her ilişki için aynı migration'da, eskisi ancak yenisi doğrulandıktan sonra düşer:

```sql
ALTER TABLE pos_sales ADD CONSTRAINT "pos_sales_tenantId_customerId_fkey"
  FOREIGN KEY ("tenantId", "customerId") REFERENCES users ("tenantId", id)
  ON DELETE SET NULL ("customerId") ON UPDATE CASCADE NOT VALID;
ALTER TABLE pos_sales VALIDATE CONSTRAINT "pos_sales_tenantId_customerId_fkey";
ALTER TABLE pos_sales DROP CONSTRAINT "pos_sales_customerId_fkey";
```

Eski FK geçerli ve bütün satırlar tek tenant'ta olduğundan `VALIDATE` veri nedeniyle başarısız olamaz.

> **22 `SET NULL` ilişkisi elle düzeltilmelidir.** Prisma `ON DELETE SET NULL` üretir; bu `tenantId`'yi de null yapmaya çalışır ve silme hata verir. Üretilen SQL'de kolon adı yazılmalıdır: `SET NULL ("customerId")`. Şemada `onDelete: SetNull` kalır. Prisma uyarı gösterir, fakat `migrate diff` fark bulmaz (denendi).

### M5 – Varsayılanlar ve sayaçlar

```sql
-- Sayaçlar bugünkü en büyük numaradan sürer. Yedi sayaç için birer satır:
INSERT INTO tenant_counters ("tenantId", key, "lastValue")
SELECT '00000000-0000-4000-8000-0000000000a1', 'supplier',
       greatest((SELECT coalesce(max(number), 0) FROM suppliers),
                (SELECT last_value FROM "suppliers_number_seq"));

ALTER TABLE suppliers ALTER COLUMN number SET DEFAULT app_next_number('supplier');
ALTER TABLE suppliers ALTER COLUMN "tenantId" SET DEFAULT app_tenant_id();   -- 88 tablo
```

| Sayaç | Kolon |
|---|---|
| `customer` | `users.customerNumber` |
| `stock_transfer` | `stock_transfers.number` |
| `stock_count` | `stock_counts.number` |
| `supplier` | `suppliers.number` |
| `purchase` | `purchase_invoices.number` |
| `supplier_payment` | `supplier_payments.number` |
| `customer_payment` | `customer_payments.number` |

Diğer değişiklikler:

- Üç günlük numara tablosunda serviste yalnızca `upsert` anahtarı değişir (Sürüm 2). `UPDATE … WHERE "dateKey"` ham SQL'i RLS altında doğru kalır.
- `inventories.warehouseId`: Anamur deposunu gösteren varsayılan **kaldırılır**. Beş yazma noktasının hepsi depoyu zaten veriyor.
- `sequence` kolonları (`account_transactions`, `supplier_transactions`, `customer_consents`) global kalır: yalnızca sıralama içindir, kullanıcıya gösterilmez.

Sayaç satırı işlem bitene kadar kilitlidir. Aynı işletmede aynı anda açılan iki fatura birbirini kısa süre bekler. Toplu müşteri aktarımı tek uzun işlemse o sürede yeni müşteri kaydı bekler; aktarım parçalara bölünmelidir.

### M6 – RLS

88 tabloda `ENABLE`, `FORCE` ve `tenant_isolation` politikası. Üç RBAC tablosunda ve platform tablolarında `hos_app` için yazma yetkisi yoktur. `tenant_branding`, `tenant_settings`, `tenant_counters`, `tenant_modules` de RLS altındadır; platform panelinin yönettiği tablolara `hos_platform` için ayrı bir politika eklenir.

Aynı migration sonunda kendini denetler ve eksik tablo varsa geri alınır:

```sql
DO $$ DECLARE missing text; BEGIN
  SELECT string_agg(c.relname, ', ') INTO missing
  FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
    AND a.attname = 'tenantId' AND NOT a.attisdropped
    AND c.relname NOT IN ('tenant_domains','subscriptions','license_audit_logs',
                          'platform_audit_logs','tenant_usage_daily')
    AND NOT (c.relrowsecurity AND c.relforcerowsecurity
             AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid));
  IF missing IS NOT NULL THEN RAISE EXCEPTION 'RLS eksik: %', missing; END IF;
END $$;
```

### M7 – Daraltma

En az bir hafta sorunsuz çalışmadan sonra: eski global unique'ler, yerine birleşiği gelen tek kolonlu FK index'leri, kullanılmayan `autoincrement` sequence'leri ve `crm_settings` kaldırılır. Üç `*_number_sequences` tablosunun birincil anahtarı `("tenantId", "dateKey")` olur. **İkinci tenant'tan önce tamamlanmalıdır**; eski global `sku` unique'i durdukça iki işletme aynı ürün kodunu kullanamaz.

## 5. Kod tarafında birlikte değişecekler

| Yer | Değişiklik |
|---|---|
| [prisma.service.ts](api/src/modules/prisma/prisma.service.ts) | Tenant sarmalayıcı ve açılışta rol denetimi |
| Unique anahtarı değişen ~45 `findUnique` ve ilgili `upsert`'ler | `findFirst` veya birleşik anahtar. Derleyici gösterir |
| [seed.ts](api/prisma/seed.ts), [catalog-import.ts](api/src/cli/catalog-import.ts) | `--tenant <slug>` zorunlu, bağlam içinde çalışır |
| `ensureRbacCatalog` | `hos_app` global kataloğa yazamaz. Yalnızca seed ve migration'da, sahip rolüyle çalışır. 17 E2E dosyası bu metodu çağırıyor; test kurulumuna taşınmalı |
| `FIRST_WAREHOUSE_ID` yedekleri | Tenant'ın varsayılan deposu. Bulunamazsa hata. [pos-return.service.ts:245](api/src/modules/pos/pos-return.service.ts:245) depo kaydı olmayan eski Anamur satışlarını da kapsar; varsayılan depo değişmişse iade yanlış depoya girmesin diye bu satışların `warehouseId` alanı M5'te ilk depoyla doldurulur |
| Advisory lock'lar | `product-import` anahtarına `tenantId` eklenir |
| `setInterval` işleri | Tenant döngüsü |
| CI, `backup.sh`, `restore-test.sh`, `ledger-consistency-check.sh` | Sahip rolüyle bağlanır. Defter denetimi tenant bazlı rapor verir |

Yerel `.env` dosyasındaki `DATABASE_URL` superuser olabilir; geliştirici kurulumu da `hos_app` kullanmalıdır, yoksa RLS hataları ancak CI'da görülür.

## 6. Doğrulama

Aynı betik M1'den hemen önce ve M6'dan sonra çalışır, çıktılar `diff` ile karşılaştırılır. Uygulama iki ölçüm arasında kapalı olmalıdır, yoksa fark normal kullanımdan da gelir.

```sql
-- 1) Bütün tabloların kesin satır sayısı
SELECT c.relname, (xpath('/row/n/text()', query_to_xml(
         format('SELECT count(*) AS n FROM %I', c.relname), false, true, '')))[1]::text AS n
FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' ORDER BY 1;

-- 2) Para ve stok toplamları
SELECT type, count(*), sum(amount) FROM account_transactions GROUP BY type ORDER BY type;
SELECT count(*), sum(credit) - sum(debit) AS supplier_debt FROM supplier_transactions;
SELECT count(*), sum(quantity), sum("reservedQuantity") FROM inventories;
SELECT status, count(*), sum("grandTotal") FROM pos_sales GROUP BY status ORDER BY status;
SELECT status, type, count(*), sum("grandTotal") FROM purchase_invoices GROUP BY 1, 2 ORDER BY 1, 2;
SELECT count(*), sum("totalAmount") FROM orders;
SELECT max("customerNumber") FROM users;
```

Yalnızca sonrasında:

- Her tabloda `tenantId <> Anamur` olan satır sayısı 0.
- `hos_app` ile bağlamsız `SELECT count(*) FROM users` → 0; Anamur bağlamıyla → tam sayı.
- `pg_constraint` içinde `convalidated = false` olan yeni kısıt yok. `inventories_quantity_check` bilerek `NOT VALID` olduğu için hariçtir.
- `prisma migrate diff` yalnızca bilinen kısmi index'leri gösterir.
- `ledger-consistency-check.sh` önceki sonuçla aynı.
- Yeni müşteri, tedarikçi ve alış faturası, önceki en büyük numaranın bir fazlasını alır.

Elle duman testi: POS 1.2.0 ile giriş, satış, iade, fiş; Admin'de stok girişi ve alış faturası onayı; mağazada sipariş; kuyruktaki bir e-postanın gönderilmesi.

## 7. Production çalıştırma sırası

Bu adımlar ayrı onay gerektirir ve bu aşamada **yapılmadı**.

1. Prova raporu onaylanır, bakım penceresi duyurulur.
2. Kasalar kapatılır, POS'ta yanıt bekleyen satış kalmadığı doğrulanır.
3. Şifreli yedek alınır, başka konteynere geri yüklenip denetlenir.
4. Doğrulama betiğinin "önce" çıktısı alınır.
5. Sürüm deploy edilir. Migration hata verirse betik konteyner değiştirmeden durur; eski sürüm çalışmayı sürdürür.
6. "Sonra" çıktısı karşılaştırılır, duman testi yapılır.
7. İlk gün hata günlüğü, outbox kuyruk boyu ve "RLS" hataları izlenir.

`main`'e push migration'ı otomatik çalıştırdığı için Sürüm 3 PR'ı pencere dışında birleştirilmemelidir.

## 8. Geri dönüş

| Durum | Yapılacak |
|---|---|
| M1–M3 sonrası sorun | Kod değişmedi. Yeni kolon ve tablolar zararsızdır, bırakılır |
| Sürüm 2 sonrası sorun | Önceki imaja dönülür; sabit varsayılan hâlâ yerindedir |
| M4–M6 sonrası sorun | Aşağıdaki betik, ardından gerekirse önceki imaj |
| M7 sonrası sorun | İleri düzeltme. Son çare yedek; aradaki satışlar kaybolur |

```sql
-- 88 tablo için üretilir. Yalnızca tek tenant varken güvenlidir.
ALTER TABLE pos_sales NO FORCE ROW LEVEL SECURITY;
ALTER TABLE pos_sales DISABLE ROW LEVEL SECURITY;
ALTER TABLE pos_sales ALTER COLUMN "tenantId"
  SET DEFAULT '00000000-0000-4000-8000-0000000000a1';
```

Sürüm 2'den önceki imaja dönülecekse yedi numara varsayılanı da eski sequence'lere, **sayaçtaki son değere ilerletilerek** bağlanır. Aksi halde aynı numara ikinci kez verilmeye çalışılır. Eski unique ve birincil anahtarlar M7'ye kadar durduğundan eski `upsert`'ler çalışır.

**İkinci tenant oluştuktan sonra bu geri dönüş kullanılamaz:** RLS'i kapatmak iki işletmenin verisini birbirine açar.

## 9. Riskler

| Risk | Önlem |
|---|---|
| `SET NULL` düzeltmesinin bir ilişkide unutulması | Testte 22 ilişkinin her birinde üst kayıt silinir. Y2 testi `confdelsetcols` kolonunu da denetler |
| Numara tekrarı | Sayaç, sequence ile `max` değerinin büyüğünden başlar; `(tenantId, number)` unique korur |
| `ALTER TABLE` kuyruğunun POS'u bekletmesi | `lock_timeout`, kapalı mağaza |
| 88 tablonun tek migration'da kilitlenmesi | Modül gruplarına bölünür: kimlik, katalog, stok, satış, satın alma, CRM, diğer |
| Faz 5'te eklenen yeni tablo | Ekler yeniden üretilir; M6 denetimi eksik RLS'i yakalar. `tenantId`'si hiç olmayan tabloyu ise Y1 testi yakalar |
| Yedeğin tek tenant için geri yüklenememesi | Mimari belgesi §12 |

## 10. Elle yönetilen kısıtlar (Ek C)

Bunlar Prisma şemasında görünmez, migration SQL'inde yaşar.

| Kısıt | Değişiklik |
|---|---|
| `warehouses_one_default` | `("tenantId") WHERE "isDefault"`. **Zorunlu**, yoksa ikinci işletmenin varsayılan deposu olamaz |
| `customer_devices_serial_active_key` | `("tenantId", "serialNumber") WHERE status <> 'RETURNED'` |
| `stock_counts_one_open`, `invoices_saleId_active_key`, `bank_transfer_notifications_paymentId_pending_key`, `purchase_invoices_supplier_number_unique` | Değişmez; zaten tenant'a ait bir UUID ile başlıyor |
| `inventory_transactions` üzerindeki sekiz kısmi unique | Değişmez; ürün, stok veya belge UUID'siyle çalışıyor |
| `crm_settings_single_check` | M7'de tabloyla birlikte kalkar |
| Tutar ve miktar `CHECK`'leri | Değişmez |
| `supplier_transactions_append_only` tetikleyicisi | Değişmez, hiçbir adımda kapatılmaz |

---

Ek A ve Ek B şemadan betikle üretildi. Ek B'deki 121 satır, migration dosyalarındaki `FOREIGN KEY` sayısıyla eşittir. "Değişmez" yazan unique'ler, ilk kolonu tenant'a ait bir kayda birleşik FK ile bağlı olduğu için tenant kapsamındadır; mevcut kod bu anahtarları kullanmayı sürdürür.

## Ek A. `tenantId` eklenecek tablolar ve unique değişiklikleri

| # | Model | Tablo | PK | Yeni unique kısıtlar |
|---|---|---|---|---|
| 1 | User | `users` | id | (tenantId, id); (tenantId, customerNumber) + tenant sayacı; (tenantId, email) |
| 2 | CorporateCustomer | `corporate_customers` | id | `userId` kalır, ek (tenantId, userId) |
| 3 | RefreshToken | `refresh_tokens` | id | — |
| 4 | AdminUser | `admin_users` | id | (tenantId, id); `userId` kalır, ek (tenantId, userId) |
| 5 | AdminUserRole | `admin_user_roles` | adminUserId+roleId | — |
| 6 | Category | `categories` | id | (tenantId, id); (tenantId, slug) |
| 7 | Brand | `brands` | id | (tenantId, id); (tenantId, slug) |
| 8 | Product | `products` | id | (tenantId, id); (tenantId, sku); (tenantId, barcode); (tenantId, slug) |
| 9 | ProductImage | `product_images` | id | (productId, contentHash) değişmez |
| 10 | AttributeTemplate | `attribute_templates` | id | (tenantId, id); (tenantId, name) |
| 11 | AttributeTemplateField | `attribute_template_fields` | id | (templateId, key) değişmez |
| 12 | ProductAttribute | `product_attributes` | id | — |
| 13 | ProductCompatibility | `product_compatibilities` | id | — |
| 14 | Warehouse | `warehouses` | id | (tenantId, id); (tenantId, code) |
| 15 | WarehouseUser | `warehouse_users` | warehouseId+userId | — |
| 16 | Inventory | `inventories` | id | (tenantId, id); (productId, warehouseId) değişmez |
| 17 | InventoryTransaction | `inventory_transactions` | id | — |
| 18 | StockTransfer | `stock_transfers` | id | (tenantId, id); (tenantId, number) + tenant sayacı |
| 19 | StockTransferItem | `stock_transfer_items` | id | (transferId, productId) değişmez |
| 20 | StockCount | `stock_counts` | id | (tenantId, id); (tenantId, number) + tenant sayacı |
| 21 | StockCountItem | `stock_count_items` | id | (countId, productId) değişmez |
| 22 | ProductPrice | `product_prices` | id | — |
| 23 | CustomerPrice | `customer_prices` | id | — |
| 24 | Cart | `carts` | id | (tenantId, id); `userId` kalır, ek (tenantId, userId) |
| 25 | CartItem | `cart_items` | id | (cartId, productId) değişmez |
| 26 | Favorite | `favorites` | id | (userId, productId) değişmez |
| 27 | ProductAlert | `product_alerts` | id | (userId, productId) değişmez |
| 28 | Address | `addresses` | id | (tenantId, id) |
| 29 | Order | `orders` | id | (tenantId, id); (tenantId, orderNumber) |
| 30 | Shipping | `shippings` | id | `orderId` kalır, ek (tenantId, orderId) |
| 31 | OrderReturn | `order_returns` | id | `orderId` kalır, ek (tenantId, orderId) |
| 32 | OrderItem | `order_items` | id | — |
| 33 | OrderStatusHistory | `order_status_history` | id | — |
| 34 | Payment | `payments` | id | (tenantId, id); (tenantId, idempotencyKey); (tenantId, paymentReference) |
| 35 | BankTransferNotification | `bank_transfer_notifications` | id | — |
| 36 | AccountTransaction | `account_transactions` | id | (tenantId, id); (tenantId, reference); `sequence` global kalır |
| 37 | CompanyBankAccount | `company_bank_accounts` | id | (tenantId, id) |
| 38 | ProcessedWebhookEvent | `processed_webhook_events` | id | (tenantId, provider, eventKey) |
| 39 | OrderNumberSequence | `order_number_sequences` | dateKey | ek (tenantId, dateKey); M7'de PK olur |
| 40 | Campaign | `campaigns` | id | (tenantId, id); (tenantId, slug) |
| 41 | CampaignProduct | `campaign_products` | id | (campaignId, productId) değişmez |
| 42 | Banner | `banners` | id | — |
| 43 | Coupon | `coupons` | id | (tenantId, id); (tenantId, code) |
| 44 | CouponUsage | `coupon_usages` | id | (couponId, orderId) değişmez |
| 45 | EmailOutbox | `email_outbox` | id | (tenantId, eventKey) |
| 46 | Notification | `notifications` | id | (tenantId, eventKey) |
| 47 | NotificationPreference | `notification_preferences` | id | `userId` kalır, ek (tenantId, userId) |
| 48 | DeviceToken | `device_tokens` | id | (tenantId, token) |
| 49 | NotificationOutbox | `notification_outbox` | id | (tenantId, eventKey) |
| 50 | ImportJob | `import_jobs` | id | (tenantId, id) |
| 51 | ImportRowResult | `import_row_results` | id | — |
| 52 | AuditLog | `audit_logs` | id | — |
| 53 | LegalPage | `legal_pages` | id | (tenantId, slug) |
| 54 | Sale | `sales` | id | (tenantId, id); (tenantId, saleNumber) |
| 55 | SaleItem | `sale_items` | id | — |
| 56 | SaleNumberSequence | `sale_number_sequences` | dateKey | ek (tenantId, dateKey); M7'de PK olur |
| 57 | Invoice | `invoices` | id | (tenantId, idempotencyKey) |
| 58 | ExternalEntityLink | `external_entity_links` | id | (tenantId, provider, entityType, entityId); (tenantId, provider, entityType, externalId) |
| 59 | PosRegister | `pos_registers` | id | (tenantId, id); (tenantId, code) |
| 60 | PosSale | `pos_sales` | id | (tenantId, id); (tenantId, saleNumber); (tenantId, idempotencyKey) |
| 61 | PosSaleItem | `pos_sale_items` | id | (tenantId, id) |
| 62 | PosPayment | `pos_payments` | id | — |
| 63 | PosSaleNumberSequence | `pos_sale_number_sequences` | dateKey | ek (tenantId, dateKey); M7'de PK olur |
| 64 | PosReturn | `pos_returns` | id | (tenantId, id); (tenantId, idempotencyKey) |
| 65 | PosReturnItem | `pos_return_items` | id | — |
| 66 | PosReturnPayment | `pos_return_payments` | id | — |
| 67 | Homepage | `homepages` | id | (tenantId, id); (tenantId, slug); `activeRevisionId` kalır, ek (tenantId, activeRevisionId) |
| 68 | HomepageSection | `homepage_sections` | id | — |
| 69 | HomepageRevision | `homepage_revisions` | id | (tenantId, id); (homepageId, version) değişmez |
| 70 | ExternalProductImport | `external_product_imports` | id | (tenantId, source, sourceKey) |
| 71 | ProductCost | `product_costs` | productId | PK kalır, ek (tenantId, productId) |
| 72 | Supplier | `suppliers` | id | (tenantId, id); (tenantId, number) + tenant sayacı; (tenantId, taxNumber) |
| 73 | PurchaseInvoice | `purchase_invoices` | id | (tenantId, id); (tenantId, number) + tenant sayacı; (tenantId, requestId) |
| 74 | PurchaseItem | `purchase_items` | id | (tenantId, id) |
| 75 | SupplierPayment | `supplier_payments` | id | (tenantId, number) + tenant sayacı; (tenantId, requestId) |
| 76 | SupplierTransaction | `supplier_transactions` | id | (tenantId, id); `sequence` global kalır; (tenantId, reference); `reversalOfId` kalır, ek (tenantId, reversalOfId) |
| 77 | CustomerProfile | `customer_profiles` | customerId | PK kalır, ek (tenantId, customerId) |
| 78 | CustomerPayment | `customer_payments` | id | (tenantId, id); (tenantId, number) + tenant sayacı; (tenantId, requestId) |
| 79 | CustomerPaymentAllocation | `customer_payment_allocations` | id | — |
| 80 | CustomerInstallment | `customer_installments` | id | (tenantId, id) |
| 81 | CustomerDevice | `customer_devices` | id | — |
| 82 | CustomerFollowUp | `customer_follow_ups` | id | (tenantId, id); (tenantId, autoKey); `previousId` kalır, ek (tenantId, previousId) |
| 83 | CustomerNote | `customer_notes` | id | — |
| 84 | CustomerDocument | `customer_documents` | id | — |
| 85 | CustomerConsent | `customer_consents` | id | `sequence` global kalır |
| 86 | MessageTemplate | `message_templates` | id | (tenantId, id); (tenantId, name) |
| 87 | MessageLog | `message_logs` | id | (tenantId, requestKey) |
| 88 | CrmSettings | `crm_settings` | id | M7'de düşer; alanları `tenant_branding` ve `tenant_settings`'e taşınır |

## Ek B. Foreign key dönüşümleri

| Tablo | Kolon | Hedef tablo | Yeni foreign key |
|---|---|---|---|
| `corporate_customers` | userId | `users` | (tenantId, userId) → (tenantId, id) CASCADE |
| `refresh_tokens` | userId | `users` | (tenantId, userId) → (tenantId, id) CASCADE |
| `admin_users` | userId | `users` | (tenantId, userId) → (tenantId, id) CASCADE |
| `admin_user_roles` | adminUserId | `admin_users` | (tenantId, adminUserId) → (tenantId, id) CASCADE |
| `admin_user_roles` | roleId | `admin_roles` | tek kolon kalır (global katalog) |
| `categories` | parentId | `categories` | (tenantId, parentId) → (tenantId, id) RESTRICT |
| `categories` | attributeTemplateId | `attribute_templates` | (tenantId, attributeTemplateId) → (tenantId, id) SET NULL ("attributeTemplateId") |
| `products` | brandId | `brands` | (tenantId, brandId) → (tenantId, id) RESTRICT |
| `products` | categoryId | `categories` | (tenantId, categoryId) → (tenantId, id) RESTRICT |
| `product_images` | productId | `products` | (tenantId, productId) → (tenantId, id) CASCADE |
| `attribute_template_fields` | templateId | `attribute_templates` | (tenantId, templateId) → (tenantId, id) CASCADE |
| `product_attributes` | productId | `products` | (tenantId, productId) → (tenantId, id) CASCADE |
| `product_compatibilities` | productId | `products` | (tenantId, productId) → (tenantId, id) CASCADE |
| `warehouse_users` | warehouseId | `warehouses` | (tenantId, warehouseId) → (tenantId, id) CASCADE |
| `warehouse_users` | userId | `users` | (tenantId, userId) → (tenantId, id) CASCADE |
| `inventories` | productId | `products` | (tenantId, productId) → (tenantId, id) RESTRICT |
| `inventories` | warehouseId | `warehouses` | (tenantId, warehouseId) → (tenantId, id) RESTRICT |
| `inventory_transactions` | inventoryId | `inventories` | (tenantId, inventoryId) → (tenantId, id) CASCADE |
| `stock_transfers` | sourceWarehouseId | `warehouses` | (tenantId, sourceWarehouseId) → (tenantId, id) RESTRICT |
| `stock_transfers` | targetWarehouseId | `warehouses` | (tenantId, targetWarehouseId) → (tenantId, id) RESTRICT |
| `stock_transfer_items` | transferId | `stock_transfers` | (tenantId, transferId) → (tenantId, id) CASCADE |
| `stock_transfer_items` | productId | `products` | (tenantId, productId) → (tenantId, id) RESTRICT |
| `stock_counts` | warehouseId | `warehouses` | (tenantId, warehouseId) → (tenantId, id) RESTRICT |
| `stock_count_items` | countId | `stock_counts` | (tenantId, countId) → (tenantId, id) CASCADE |
| `stock_count_items` | productId | `products` | (tenantId, productId) → (tenantId, id) RESTRICT |
| `product_prices` | productId | `products` | (tenantId, productId) → (tenantId, id) CASCADE |
| `customer_prices` | customerId | `users` | (tenantId, customerId) → (tenantId, id) CASCADE |
| `customer_prices` | productId | `products` | (tenantId, productId) → (tenantId, id) CASCADE |
| `carts` | userId | `users` | (tenantId, userId) → (tenantId, id) CASCADE |
| `cart_items` | cartId | `carts` | (tenantId, cartId) → (tenantId, id) CASCADE |
| `cart_items` | productId | `products` | (tenantId, productId) → (tenantId, id) RESTRICT |
| `favorites` | userId | `users` | (tenantId, userId) → (tenantId, id) CASCADE |
| `favorites` | productId | `products` | (tenantId, productId) → (tenantId, id) CASCADE |
| `product_alerts` | userId | `users` | (tenantId, userId) → (tenantId, id) CASCADE |
| `product_alerts` | productId | `products` | (tenantId, productId) → (tenantId, id) CASCADE |
| `addresses` | userId | `users` | (tenantId, userId) → (tenantId, id) CASCADE |
| `orders` | userId | `users` | (tenantId, userId) → (tenantId, id) RESTRICT |
| `orders` | shippingAddressId | `addresses` | (tenantId, shippingAddressId) → (tenantId, id) SET NULL ("shippingAddressId") |
| `orders` | billingAddressId | `addresses` | (tenantId, billingAddressId) → (tenantId, id) SET NULL ("billingAddressId") |
| `orders` | couponId | `coupons` | (tenantId, couponId) → (tenantId, id) SET NULL ("couponId") |
| `shippings` | orderId | `orders` | (tenantId, orderId) → (tenantId, id) CASCADE |
| `order_returns` | orderId | `orders` | (tenantId, orderId) → (tenantId, id) CASCADE |
| `order_returns` | createdByUserId | `users` | (tenantId, createdByUserId) → (tenantId, id) SET NULL ("createdByUserId") |
| `order_items` | orderId | `orders` | (tenantId, orderId) → (tenantId, id) CASCADE |
| `order_items` | productId | `products` | (tenantId, productId) → (tenantId, id) SET NULL ("productId") |
| `order_status_history` | orderId | `orders` | (tenantId, orderId) → (tenantId, id) CASCADE |
| `payments` | orderId | `orders` | (tenantId, orderId) → (tenantId, id) CASCADE |
| `bank_transfer_notifications` | orderId | `orders` | (tenantId, orderId) → (tenantId, id) CASCADE |
| `bank_transfer_notifications` | userId | `users` | (tenantId, userId) → (tenantId, id) RESTRICT |
| `bank_transfer_notifications` | paymentId | `payments` | (tenantId, paymentId) → (tenantId, id) CASCADE |
| `bank_transfer_notifications` | bankAccountId | `company_bank_accounts` | (tenantId, bankAccountId) → (tenantId, id) SET NULL ("bankAccountId") |
| `account_transactions` | userId | `users` | (tenantId, userId) → (tenantId, id) RESTRICT |
| `account_transactions` | orderId | `orders` | (tenantId, orderId) → (tenantId, id) SET NULL ("orderId") |
| `account_transactions` | paymentId | `payments` | (tenantId, paymentId) → (tenantId, id) SET NULL ("paymentId") |
| `campaign_products` | campaignId | `campaigns` | (tenantId, campaignId) → (tenantId, id) CASCADE |
| `campaign_products` | productId | `products` | (tenantId, productId) → (tenantId, id) CASCADE |
| `coupon_usages` | couponId | `coupons` | (tenantId, couponId) → (tenantId, id) RESTRICT |
| `coupon_usages` | userId | `users` | (tenantId, userId) → (tenantId, id) RESTRICT |
| `coupon_usages` | orderId | `orders` | (tenantId, orderId) → (tenantId, id) RESTRICT |
| `notifications` | userId | `users` | (tenantId, userId) → (tenantId, id) CASCADE |
| `notification_preferences` | userId | `users` | (tenantId, userId) → (tenantId, id) CASCADE |
| `device_tokens` | userId | `users` | (tenantId, userId) → (tenantId, id) CASCADE |
| `import_row_results` | jobId | `import_jobs` | (tenantId, jobId) → (tenantId, id) CASCADE |
| `sales` | customerId | `users` | (tenantId, customerId) → (tenantId, id) SET NULL ("customerId") |
| `sales` | createdById | `users` | (tenantId, createdById) → (tenantId, id) RESTRICT |
| `sales` | cancelledById | `users` | (tenantId, cancelledById) → (tenantId, id) SET NULL ("cancelledById") |
| `sale_items` | saleId | `sales` | (tenantId, saleId) → (tenantId, id) CASCADE |
| `sale_items` | productId | `products` | (tenantId, productId) → (tenantId, id) SET NULL ("productId") |
| `invoices` | saleId | `sales` | (tenantId, saleId) → (tenantId, id) RESTRICT |
| `invoices` | customerId | `users` | (tenantId, customerId) → (tenantId, id) RESTRICT |
| `invoices` | createdById | `users` | (tenantId, createdById) → (tenantId, id) RESTRICT |
| `invoices` | billingAddressId | `addresses` | (tenantId, billingAddressId) → (tenantId, id) SET NULL ("billingAddressId") |
| `pos_registers` | warehouseId | `warehouses` | (tenantId, warehouseId) → (tenantId, id) RESTRICT |
| `pos_sales` | registerId | `pos_registers` | (tenantId, registerId) → (tenantId, id) RESTRICT |
| `pos_sales` | warehouseId | `warehouses` | (tenantId, warehouseId) → (tenantId, id) RESTRICT |
| `pos_sales` | userId | `users` | (tenantId, userId) → (tenantId, id) RESTRICT |
| `pos_sales` | customerId | `users` | (tenantId, customerId) → (tenantId, id) SET NULL ("customerId") |
| `pos_sales` | cancelledById | `users` | (tenantId, cancelledById) → (tenantId, id) SET NULL ("cancelledById") |
| `pos_sale_items` | saleId | `pos_sales` | (tenantId, saleId) → (tenantId, id) CASCADE |
| `pos_sale_items` | productId | `products` | (tenantId, productId) → (tenantId, id) SET NULL ("productId") |
| `pos_payments` | saleId | `pos_sales` | (tenantId, saleId) → (tenantId, id) CASCADE |
| `pos_returns` | saleId | `pos_sales` | (tenantId, saleId) → (tenantId, id) RESTRICT |
| `pos_returns` | userId | `users` | (tenantId, userId) → (tenantId, id) RESTRICT |
| `pos_return_items` | returnId | `pos_returns` | (tenantId, returnId) → (tenantId, id) CASCADE |
| `pos_return_items` | saleItemId | `pos_sale_items` | (tenantId, saleItemId) → (tenantId, id) RESTRICT |
| `pos_return_items` | productId | `products` | (tenantId, productId) → (tenantId, id) SET NULL ("productId") |
| `pos_return_payments` | returnId | `pos_returns` | (tenantId, returnId) → (tenantId, id) CASCADE |
| `homepages` | activeRevisionId | `homepage_revisions` | (tenantId, activeRevisionId) → (tenantId, id) SET NULL ("activeRevisionId") |
| `homepage_sections` | homepageId | `homepages` | (tenantId, homepageId) → (tenantId, id) CASCADE |
| `homepage_revisions` | homepageId | `homepages` | (tenantId, homepageId) → (tenantId, id) CASCADE |
| `external_product_imports` | importedProductId | `products` | (tenantId, importedProductId) → (tenantId, id) SET NULL ("importedProductId") |
| `product_costs` | productId | `products` | (tenantId, productId) → (tenantId, id) CASCADE |
| `purchase_invoices` | supplierId | `suppliers` | (tenantId, supplierId) → (tenantId, id) RESTRICT |
| `purchase_invoices` | warehouseId | `warehouses` | (tenantId, warehouseId) → (tenantId, id) RESTRICT |
| `purchase_invoices` | originalId | `purchase_invoices` | (tenantId, originalId) → (tenantId, id) RESTRICT |
| `purchase_items` | invoiceId | `purchase_invoices` | (tenantId, invoiceId) → (tenantId, id) CASCADE |
| `purchase_items` | productId | `products` | (tenantId, productId) → (tenantId, id) RESTRICT |
| `purchase_items` | originalItemId | `purchase_items` | (tenantId, originalItemId) → (tenantId, id) RESTRICT |
| `supplier_payments` | supplierId | `suppliers` | (tenantId, supplierId) → (tenantId, id) RESTRICT |
| `supplier_payments` | invoiceId | `purchase_invoices` | (tenantId, invoiceId) → (tenantId, id) RESTRICT |
| `supplier_transactions` | supplierId | `suppliers` | (tenantId, supplierId) → (tenantId, id) RESTRICT |
| `supplier_transactions` | reversalOfId | `supplier_transactions` | (tenantId, reversalOfId) → (tenantId, id) RESTRICT |
| `customer_profiles` | customerId | `users` | (tenantId, customerId) → (tenantId, id) CASCADE |
| `customer_payments` | customerId | `users` | (tenantId, customerId) → (tenantId, id) RESTRICT |
| `customer_payments` | registerId | `pos_registers` | (tenantId, registerId) → (tenantId, id) RESTRICT |
| `customer_payment_allocations` | paymentId | `customer_payments` | (tenantId, paymentId) → (tenantId, id) RESTRICT |
| `customer_payment_allocations` | debtId | `account_transactions` | (tenantId, debtId) → (tenantId, id) RESTRICT |
| `customer_payment_allocations` | installmentId | `customer_installments` | (tenantId, installmentId) → (tenantId, id) RESTRICT |
| `customer_installments` | customerId | `users` | (tenantId, customerId) → (tenantId, id) RESTRICT |
| `customer_installments` | debtId | `account_transactions` | (tenantId, debtId) → (tenantId, id) RESTRICT |
| `customer_devices` | customerId | `users` | (tenantId, customerId) → (tenantId, id) RESTRICT |
| `customer_devices` | posSaleId | `pos_sales` | (tenantId, posSaleId) → (tenantId, id) SET NULL ("posSaleId") |
| `customer_follow_ups` | customerId | `users` | (tenantId, customerId) → (tenantId, id) RESTRICT |
| `customer_follow_ups` | previousId | `customer_follow_ups` | (tenantId, previousId) → (tenantId, id) SET NULL ("previousId") |
| `customer_notes` | customerId | `users` | (tenantId, customerId) → (tenantId, id) RESTRICT |
| `customer_documents` | customerId | `users` | (tenantId, customerId) → (tenantId, id) RESTRICT |
| `customer_consents` | customerId | `users` | (tenantId, customerId) → (tenantId, id) RESTRICT |
| `message_logs` | customerId | `users` | (tenantId, customerId) → (tenantId, id) RESTRICT |
| `message_logs` | templateId | `message_templates` | (tenantId, templateId) → (tenantId, id) SET NULL ("templateId") |
