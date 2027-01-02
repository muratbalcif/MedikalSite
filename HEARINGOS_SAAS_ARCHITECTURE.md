# HearingOS – SaaS Mimarisi (SAAS-01)

Tarih: 2 Ocak 2027 · Temel commit: `5236c7d` + çalışma ağacındaki commit edilmemiş Faz 5 (CRM) değişiklikleri
Kapsam: yalnızca analiz ve tasarım. Uygulama kodu, veritabanı ve production değiştirilmedi.
İkinci belge: [HEARINGOS_TENANT_MIGRATION_PLAN.md](HEARINGOS_TENANT_MIGRATION_PLAN.md)

## 1. Özet ve teknik kararlar

Mevcut uygulama tek işletme için yazılmış, sağlam bir modüler monolit. Mikroservise bölmeye veya yeniden yazmaya gerek yok. Tenant izolasyonu veritabanında zorlanırsa servis kodunun büyük bölümü değişmeden kalır.

| # | Karar | Gerekçe |
|---|---|---|
| K1 | Ortak veritabanı, ortak şema, her işletme tablosunda `tenantId` | İstenen model. 91 modelin 88'i kapsama girer |
| K2 | PostgreSQL Row Level Security **zorunlu** kullanılacak | Kodda 65 ham SQL ve 226 `findUnique` çağrısı var. Hepsine elle filtre eklemek ve hiçbirini unutmamak gerçekçi değil |
| K3 | Uygulama veritabanına superuser olmayan `hos_app` rolüyle bağlanacak | Bugün bağlandığı rol superuser. Superuser RLS'i **sessizce atlar** (ölçüldü, §13) |
| K4 | Foreign key'ler birleşik olacak: `(tenantId, xId) → (tenantId, id)` | FK kontrolleri RLS'i atlar. Tek kolonlu FK ile Tenant B, Tenant A'nın ürününe bağlanabiliyor (ölçüldü) |
| K5 | `tenantId` değerini veritabanı varsayılanı doldurur: `app_tenant_id()` | Mevcut `create` çağrıları ve iç içe yazmalar değişmeden çalışır. Bağlam yoksa yazma reddedilir |
| K6 | Tenant, isteğin **host** adından bulunur; token'daki `tid` ile karşılaştırılır | Frontend'in gönderdiği `tenantId` hiçbir yerde okunmaz |
| K7 | Kullanıcılar tenant'a aittir: `(tenantId, email)` unique | Aynı kişi iki işletmede iki ayrı hesaptır. İşletmeler birbirinin kullanıcısından haberdar olmaz |
| K8 | Platform yönetimi ayrı kullanıcı tablosu, ayrı JWT secret, ayrı DB rolü ve ayrı süreç | Tenant `SUPER_ADMIN` rolü hiçbir koşulda platform yetkisi vermez |
| K9 | Lisans durumu tarihlerden **hesaplanır**, zamanlanmış işle değiştirilmez | İş çalışmazsa lisans yanlış kalmaz |
| K10 | Eski adresler (`api.`, `admin.`, `www.anamurmedikalisitme.com`) Anamur tenant'ının domain kaydı olur | Kurulu POS 1.2.0 ve mobil uygulama güncellenmeden çalışmaya devam eder |

Onayınızı bekleyen ürün kararları §17'dedir.

## 2. Mevcut mimari

```text
Android ─┐
Web (Next.js 15, :3102) ──┐
Admin (Next.js 15, :3101) ┼─► NestJS 11 API (:3100, /api/v1) ─► PostgreSQL 16 (Prisma 6.19)
POS (React 19 + Tauri 2) ─┘                                  └► Redis 7
                                    Cloudflare R2 · Resend · FCM · KolayBi
```

Tek VPS, tek Docker Compose, `main` dalına push ile otomatik deploy. API tek süreçtir; arka plan işleri bu sürecin içinde `setInterval` ile çalışır.

| Ölçü | Değer |
|---|---|
| Prisma modeli (tablo) | 91 |
| Foreign key | 121 (şema ve migration'larda aynı sayı) |
| Index tanımı (`@@index`) | 246 |
| Migration | 39 |
| Controller | 50 |
| `$transaction` çağrısı | 90 (33'ü dizi biçiminde) |
| Ham SQL çağrısı | 65 (28 dosya) |
| E2E test dosyası | 19 |

Kod sayıları Faz 5 yazılırken alındı; faz tamamlandığında birkaç birim artacaktır.

### 2.1 İstenen modeller ve ilişkileri

| Model | Bugünkü durum | Tenant dönüşümünde |
|---|---|---|
| `User` | Hem müşteri hem personel. `email` global unique, `customerNumber` global sayaç | `(tenantId, email)`, tenant bazlı sayaç. 30 tablonun bağlandığı merkez model |
| `Role` (`AdminRole`) | `AdminRoleCode` enum'undan gelen 8 sabit rol | Global katalog kalır |
| `Permission` (`AdminPermission`, `AdminRolePermission`) | Kodda sabit liste, DB'de kopyası. Düzenleyen ekran yok | Global katalog kalır. Uygulama rolü yalnızca okur |
| `AdminUser`, `AdminUserRole` | Kullanıcıyı role bağlar | `tenantId` alır. "Son SUPER_ADMIN silinemez" kuralı kendiliğinden tenant bazlı olur |
| `Product` | `sku`, `barcode`, `slug` global unique | Üçü de `(tenantId, …)` |
| `Inventory` | `(productId, warehouseId)` unique. `warehouseId` varsayılanı **Anamur deposunun sabit UUID'si** | Varsayılan kaldırılır |
| `Warehouse` | `code` unique. En fazla bir varsayılan depo (kısmi unique) | `(tenantId, code)`, tenant başına bir varsayılan |
| `PosRegister` | `code` unique, isteğe bağlı depo | `(tenantId, code)` |
| `PosSale` | `saleNumber`, `idempotencyKey` unique. Kasa, depo, kasiyer, müşteri bağları | İkisi de `(tenantId, …)` |
| `Supplier` | `number`, `taxNumber` unique | Aynı tedarikçi birden çok işletmede bulunabilir |
| `PurchaseInvoice` | `number`, `requestId` unique. Tedarikçi, depo ve özgün faturaya bağlı | `(tenantId, …)` |
| `SupplierTransaction` | Salt eklemeli defter: DB tetikleyicisi UPDATE ve DELETE'i reddeder | Geri doldurma UPDATE ile **yapılamaz**; bkz. migration planı §4 |
| `SupplierPayment` | `number`, `requestId` unique | `(tenantId, …)` |

88 tablonun ve 118 ilişkinin tam listesi migration planının eklerindedir.

### 2.2 Kimlik doğrulama ve yetkilendirme

- Access token 15 dakika, refresh token 30 gün; ayrı secret'lar. Refresh token veritabanında hash'li, döndürmeli ve yeniden kullanım algılamalı ([token.service.ts](api/src/modules/auth/token/token.service.ts)).
- Token yalnızca `sub`, `email`, `userType` taşır. Roller her istekte veritabanından okunur, yani yetki iptali anında etkilidir. Bu özellik korunacak.
- `PermissionsGuard` ve `RolesGuard` içinde `SUPER_ADMIN` bütün kontrolleri atlar. Lisans kontrolü bu yüzden **ayrı** bir guard olmalı; yoksa işletme sahibi lisanssız modülü açabilir.
- Admin ve POS token'ları `localStorage`'da tutar. Her işletmenin kendi alt alan adı olduğu için tarayıcı bunları işletmeler arasında paylaşmaz. Web, `HttpOnly` cookie kullanır.
- `AdminRbacController.lookup` herhangi bir kullanıcıyı e-posta ile bulur. RLS olmadan bu uç nokta bütün işletmelerin kullanıcılarını açardı.

### 2.3 Koddaki tenant tuzakları

Bunlar tek işletmeyle sorunsuz çalışır, ikinci işletme eklendiği anda açık veya hata olur. Hepsi ikinci işletmeden **önce** kapanmalı.

| # | Bulgu | Yer | Sonuç |
|---|---|---|---|
| T1 | Uygulama superuser ile bağlanıyor (`POSTGRES_USER`) | [docker-compose.production.yml](docker-compose.production.yml), CI | RLS hiç çalışmaz, testler de bunu göstermez |
| T2 | KolayBi kimliği ortam değişkeninden; access token süreç belleğinde tek | [kolaybi.client.ts:42](api/src/modules/invoices/clients/kolaybi.client.ts:42) | B işletmesinin e-faturası Anamur'un hesabından kesilir |
| T3 | IBAN, banka adı, site adı ve destek e-postası ortam değişkeninden | [site.controller.ts](api/src/modules/site/site.controller.ts) | B'nin müşterisine Anamur'un IBAN'ı gösterilir |
| T4 | E-posta bağlantıları `CORS_ORIGINS` listesinin ilk adresinden üretiliyor | [email-outbox.service.ts:171](api/src/modules/payments/email-outbox.service.ts:171) | B'nin müşterisi Anamur sitesine yönlenir |
| T5 | Ana sayfa önizleme token'ı yalnızca `purpose` taşıyor | [homepage-admin.service.ts:364](api/src/modules/homepage/homepage-admin.service.ts:364) | A'nın token'ı B'nin taslağında da geçerli olur |
| T6 | Ürün görseli kaydında istemcinin verdiği `objectKey` için yalnızca biçim ve URL eşleşmesi denetleniyor; silmede bu anahtar siliniyor | [products.service.ts:1044](api/src/modules/products/products.service.ts:1044) | B, A'nın dosya anahtarını kendi ürününe kaydedip silebilir |
| T7 | Yükleme klasörünü istemci belirliyor | [admin-uploads.controller.ts:88](api/src/modules/storage/admin-uploads.controller.ts:88) | Dosya yolunda tenant ayrımı yok |
| T8 | Sabit depo UUID'si şema varsayılanı ve iki kod yedeği olarak duruyor | [inventory.service.ts:37](api/src/modules/inventory/inventory.service.ts:37), [pos-return.service.ts:245](api/src/modules/pos/pos-return.service.ts:245) | B'nin stok satırı Anamur deposunu gösterir |
| T9 | Ürün içe aktarma kilidi global: `hashtext('product-import')` | [imports.service.ts:574](api/src/modules/imports/imports.service.ts:574) | Bir işletmenin aktarımı diğerlerini bekletir |
| T10 | Express `trust proxy` ayarlı değil | [main.ts](api/src/main.ts) | Ters vekil arkasında istek sınırı, istemcinin değil vekilin IP'sine göre sayılır. Giriş sınırı (dakikada 10) bütün kullanıcılarca paylaşılır |
| T11 | `number` alanları global `autoincrement` | Şemada 7 alan | B'nin ilk tedarikçisi `TED-00847` olur ve platform hacmi sızar |
| T12 | Arka plan işleri bütün tabloyu tarıyor | 3 `setInterval` işi ve Faz 5 işleri | RLS açıldığında bağlamsız iş sıfır satır görür ve **sessizce durur** |
| T13 | `new PrismaClient()` kullanan araçlar | [seed.ts](api/prisma/seed.ts), [catalog-import.ts](api/src/cli/catalog-import.ts) | Tenant bağlamı almaları gerekir |

T10 bugün de geçerli bir kusurdur. Etkisi öndeki vekilin yapılandırmasına bağlıdır; VPS'e bağlanılmadığı için canlıda doğrulanmadı.

## 3. Önerilen mimari

```text
anamur.hearingos.com ─┐                        ┌─ /api/v1/* ─► API (hos_app rolü, RLS)
merkezb.hearingos.com ┼─► Caddy (wildcard TLS) ┤                 │ AsyncLocalStorage: tenantId
www.anamurmedikal…    │                        ├─ admin host ─► Next.js Admin
api.anamurmedikal… ───┘                        └─ mağaza host ► Next.js Web
platform.hearingos.com ─► Platform API (hos_platform rolü, ayrı süreç, ayrı JWT secret)
                                                        │
              PostgreSQL 16 ─ platform tabloları + 88 tenant tablosu
              Redis ─ t:{tenantId}:… anahtarları
              R2 public  t/{tenantId}/…     R2 private  t/{tenantId}/…
```

Bir isteğin yolu:

1. Caddy isteği kabul eder ve `X-Forwarded-Host` değerini kendisi yazar.
2. `RequestIdMiddleware` → **`TenantMiddleware`**: host çözülür, bilinmiyorsa 404. Bağlam `AsyncLocalStorage` ile açılır.
3. `ThrottlerGuard`: anahtar `tenantId + gerçek IP`.
4. **`LicenseGuard`** (global): controller'ın modülü lisanslı mı?
5. `JwtAccessGuard`: imza + `token.tid === bağlam.tenantId`. Kullanıcı RLS altında okunur.
6. `PermissionsGuard` / `RolesGuard`: bugünkü gibi.
7. Servis: mevcut kod. Her sorgu `app.tenant_id` ayarlı bir işlemde çalışır.

Tek kod tabanı ve tek API imajı korunur. Platform API aynı imajın ikinci giriş noktasıdır (`main.platform.ts`).

## 4. Tenant veri modeli

```prisma
enum TenantStatus { PROVISIONING ACTIVE SUSPENDED CLOSED }

model Tenant {
  id          String       @id @default(uuid()) @db.Uuid
  slug        String       @unique            // anamur → anamur.hearingos.com
  name        String
  status      TenantStatus @default(PROVISIONING)
  timezone    String       @default("Europe/Istanbul")
  suspendedAt DateTime?
  suspendReason String?
  createdAt   DateTime     @default(now())
  updatedAt   DateTime     @updatedAt
  @@map("tenants")
}

enum TenantDomainKind { ADMIN STOREFRONT API }

model TenantDomain {
  hostname          String           @id      // küçük harf, punycode, portsuz
  tenantId          String           @db.Uuid
  kind              TenantDomainKind
  isPrimary         Boolean          @default(false)
  verificationToken String?
  verifiedAt        DateTime?                 // null iken hiç çözülmez
  @@index([tenantId])
  @@map("tenant_domains")
}

model TenantSettings {                        // bugünkü ortam değişkenlerinin yerine
  tenantId        String @id @db.Uuid
  address         String?
  emailFromName   String?
  emailReplyTo    String?
  paymentExpiryHours Int @default(24)
  autoTasks       Boolean @default(true)      // crm_settings'ten gelir
  integrations    Json   @default("{}")       // gizli olmayan: KolayBi baseUrl, sandbox
  secrets         Bytes?                      // AES-256-GCM, anahtar ortamda, AAD = tenantId
  @@map("tenant_settings")
}

model TenantCounter {
  tenantId  String @db.Uuid
  key       String                            // customer, supplier, purchase, …
  lastValue Int
  @@id([tenantId, key])
  @@map("tenant_counters")
}
```

İş tablosu örneği:

```prisma
model PosSale {
  id         String  @id @default(uuid()) @db.Uuid
  tenantId   String  @default(dbgenerated("app_tenant_id()")) @db.Uuid
  saleNumber String
  customerId String? @db.Uuid
  …
  tenant   Tenant @relation(fields: [tenantId], references: [id], onDelete: Restrict)
  customer User?  @relation("PosSaleCustomer", fields: [tenantId, customerId],
                            references: [tenantId, id], onDelete: SetNull)
  @@unique([tenantId, id])
  @@unique([tenantId, saleNumber])
  @@unique([tenantId, idempotencyKey])
  @@index([tenantId, createdAt])
}
```

`Tenant` silinemez (`onDelete: Restrict`). Kapatılan işletme `CLOSED` olur; kalıcı silme ayrı, onaylı bir süreçtir.

### 4.1 RLS

```sql
CREATE FUNCTION app_tenant_id() RETURNS uuid LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;

ALTER TABLE pos_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos_sales FORCE  ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON pos_sales
  USING      ("tenantId" = (SELECT app_tenant_id()))
  WITH CHECK ("tenantId" = (SELECT app_tenant_id()));
```

- `nullif` gereklidir: `SET LOCAL` bittikten sonra ayar `NULL` değil boş dize olur (ölçüldü).
- Bağlam yoksa okuma sıfır satır döndürür, yazma hata verir. Sistem kapalı tarafa düşer.

| DB rolü | Kullanan | Yetki |
|---|---|---|
| Mevcut `POSTGRES_USER` | Yalnızca `prisma migrate deploy`, yedek, bakım | Şema sahibi. Uygulamaya verilmez |
| `hos_app` | API ve arka plan işleri | İş tablolarında DML, global katalogda yalnızca SELECT. `NOSUPERUSER NOBYPASSRLS` |
| `hos_platform` | Platform API | Yalnızca platform tabloları. İş tablolarına erişimi yok. Yeni işletmenin ilk kullanıcı ve deposu, ikinci bir `hos_app` bağlantısıyla o tenant'ın bağlamında yazılır |

API açılışta rolünü denetler: `rolsuper` veya `rolbypassrls` doğruysa production'da **başlamaz**. T1'in geri gelmesini önleyen budur.

Host çözümlemesi bağlamdan önce çalıştığı için `hos_app`, `tenants` ve `tenant_domains` tablolarını doğrudan okumaz. Tek satır döndüren `app_resolve_host(text)` adlı `SECURITY DEFINER` fonksiyonunu çağırır. Böylece uygulama açığı işletme listesini döktüremez.

### 4.2 Prisma katmanı

Bağımsız iki katman uygulanır:

1. **Uygulama:** Prisma uzantısı üst düzey `where` koşuluna `tenantId` ekler.
2. **Veritabanı:** her çağrı `set_config('app.tenant_id', …, true)` ile başlayan işlemde çalışır. Ham SQL, `include` ve iç içe yazmaları da RLS kapsar.

```ts
const run = new AsyncLocalStorage<{ tenantId: string }>();

const scoped = raw.$extends({ query: { $allModels: { $allOperations: addTenantToWhere } } });

// İşlem dışındaki çağrı: kendi kısa işlemini açar.
const outer = raw.$extends({ query: { $allOperations({ model, operation, args }) {
  const exec = (c) => model ? c[lowerFirst(model)][operation](args) : c[operation](args);
  const open = batch.getStore();
  return open ? exec(open)
              : scoped.$transaction(async (c) => { await setTenant(c); return exec(c); }, LIMITS);
}}});

// $transaction(fn) ve $transaction([...]) sarmalanır: önce setTenant, sonra iş.
```

Bu desen gerçek PostgreSQL 16 ve Prisma 6.19.3 ile denendi (§13). Bilinmesi gereken üç nokta:

- **Tembel sorgu tuzağı:** `run.run(ctx, () => prisma.x.findMany())` sorguyu bağlamın dışında çalıştırır, çünkü Prisma sorguyu `await` anında başlatır. İşlerde `run.run(ctx, async () => await f())` kullanılmalı. HTTP'de `next()` bağlamın içinde çağrıldığı için sorun yok.
- **Süre sınırı:** Prisma etkileşimli işlemi varsayılan olarak 5 saniyede keser. Sarmalanan raporlar buna takılmasın diye `LIMITS` açıkça verilmeli (öneri: `maxWait` 5 s, `timeout` 30 s).
- **Maliyet:** yerel ölçümde tek `findUnique` 0,37 ms'den 1,29 ms'ye çıktı.

Unique anahtarı değişen alanlara yapılan yaklaşık 45 `findUnique` çağrısı (`sku`, `email`, `slug`, `idempotencyKey`, `requestId`…) `findFirst`'e veya birleşik anahtara çevrilecek. Derleyici hepsini hata olarak gösterir. Bu anahtarları kullanan `upsert` çağrıları için de aynısı geçerlidir.

### 4.3 RLS'in kapsamadıkları

| Konu | Önlem |
|---|---|
| FK kontrolleri RLS'i atlar | Birleşik FK (K4) |
| FK'sı olmayan `uuid` alanlar (`createdById`, `ownerId`, `assigneeId`…) | Oturumdan gelenler güvenli. İstemciden gelen `ownerId` ve `assigneeId` için kayıt RLS altında okunarak doğrulanır |
| Advisory lock | Anahtara `tenantId` eklenir |
| Redis, R2, süreç belleği, dış servisler | §9 ve §11 |
| `SECURITY DEFINER` fonksiyonlar | En az sayıda, sabit `search_path`, yalnızca `hos_app`'e `EXECUTE` |

## 5. Domain ve tenant resolution

Çözümleme kuralları:

1. Host yalnızca güvenilen vekilden gelen `X-Forwarded-Host`'tan, yoksa `Host`'tan okunur. Express `trust proxy` gerçek atlama sayısına göre ayarlanır.
2. Küçük harfe çevrilir, port ve sondaki nokta atılır, biçimi doğrulanır.
3. `app_resolve_host` ile **tam eşleşme** aranır. Joker ya da "slug'ı ayıkla" mantığı yoktur; `*.hearingos.com` adresleri de tabloda kayıtlıdır.
4. Bulunamazsa 404 `UNKNOWN_HOST`. Varsayılan tenant **yoktur**.
5. İşletme `SUSPENDED` ise yalnızca branding döner, geri kalanı 403 `TENANT_SUSPENDED`.

Saldırgan `Host` başlığını değiştirebilir; bu ona yalnızca başka bir işletmenin giriş kapısını gösterir. Token'daki `tid` uyuşmadığı ve kullanıcı RLS altında bulunamadığı için oturumu orada geçmez.

| Konu | Tasarım |
|---|---|
| Admin'in API adresi | Aynı origin: `/api/v1`. Bugün derleme anında gömülen `NEXT_PUBLIC_API_BASE_URL` tek imajla çok işletmeyi engelliyor |
| CORS | Yeni adreslerde gerekmez. Mevcut liste eski alan adları ve Tauri origin'i için kalır |
| Sunucu tarafı istekler | Web, API'ye `http://api:3000` ile gider; host `api` olur ve **reddedilir**. Next.js gelen host'u `X-Forwarded-Host` ile iletmelidir |
| Sağlık kontrolü | `/api/v1/health*` çözümlemeden muaf; konteyner `127.0.0.1` ile soruyor |
| Ayrılmış slug'lar | `www, api, admin, platform, app, mail, cdn, static, status, support, test, staging` |
| Wildcard TLS | DNS-01 doğrulaması gerekir |
| Custom domain | `TXT _hearingos.<domain>` ile sahiplik doğrulanır, sonra `verifiedAt` yazılır. Caddy on-demand TLS, sertifika istemeden önce API'ye sorar |
| Cookie | Host'a özel. `.hearingos.com` kapsamlı cookie yasak |
| Token | `tid` eklenir. Eski access token'lar 15 dakikada ölür; istemci 401'de otomatik yeniler. Eski refresh token'lar RLS altındaki kayıttan doğrulandığı için geçerli kalır |

Mevcut adreslerin eşlemesi:

| Host | Tür | Tenant |
|---|---|---|
| `anamur.hearingos.com` | ADMIN | Anamur |
| `admin.anamurmedikalisitme.com` | ADMIN | Anamur |
| `api.anamurmedikalisitme.com` | API | Anamur (POS 1.2.0 ve mobil) |
| `www.anamurmedikalisitme.com` ve kök alan adı | STOREFRONT | Anamur |

## 6. White-label tasarımı

```prisma
model TenantBranding {
  tenantId       String   @id @db.Uuid
  businessName   String                 // belgelerdeki ticari ad
  displayName    String                 // menü ve sekme başlığı
  logoUrl        String?
  faviconUrl     String?
  primaryColor   String   @default("#1b6b8f")
  secondaryColor String   @default("#16324f")
  accentColor    String   @default("#2a7f8f")
  loginTitle     String?
  supportEmail   String?
  supportPhone   String?
  customDomain   String?                // istenen alan adı; yönlendirmede KULLANILMAZ
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt
  @@map("tenant_branding")
}
```

`customDomain` istendiği gibi duruyor, ama yalnızca talebi gösterir. İstek yönlendirmesi her zaman doğrulanmış `TenantDomain` kaydından yapılır. Aksi halde bir işletme bu alana başkasının alan adını yazarak trafiği üzerine alabilirdi.

**Uç noktalar:** `GET /branding` (herkese açık, host'un tenant'ı, parametre almaz) ve `PATCH /admin/branding` (`branding.manage`).

**Doğrulama:**

| Alan | Kural |
|---|---|
| Renkler | `^#[0-9a-fA-F]{6}$` ve DB `CHECK`. `primary` ile `secondary` beyaz yazıyla en az 4,5:1 kontrast vermeli. Bugünkü değerler 5,92, 13,1 ve 4,63 ile geçiyor |
| Logo, favicon | Yalnızca kendi yüklediği dosya: URL tenant'ın R2 önekiyle başlamalı. PNG, JPEG, WEBP. SVG yasağı sürer (script taşıyabilir) |
| Metinler | Uzunluk sınırı. React kaçışlar, HTML kabul edilmez |
| Serbest CSS veya HTML | Desteklenmez |

**Uygulama:** kök layout sunucuda branding'i okur ve doğrulanmış değerleri `<html style>` üzerinde CSS değişkeni olarak yazar. Sayfa ilk boyamada doğru markayla gelir.

| Alan | CSS değişkeni |
|---|---|
| primaryColor | `--primary` |
| secondaryColor | `--primary-dark`, `--navy` |
| accentColor | `--accent` |

Değişkenler [globals.css](admin/app/globals.css) içinde zaten var, ancak bileşenler çoğunlukla kullanmıyor: Admin'de 65 dosyada 203 sabit renk kodu bulunuyor, neredeyse tamamı dört renk (`#16324f`, `#1b6b8f`, `#d9e8ef`, `#f0f5f8`). Dönüşüm mekaniktir. Açık tonlar `color-mix()` ile ana renkten türetilir.

**Karışmayı önleyen kural:** branding isteği `cache: 'no-store'` ile yapılır ve layout host'u `headers()` ile okur. Next.js'in statik üretimi ya da veri önbelleği açık kalırsa bir işletmenin markası diğerine gösterilir. Bunun için ayrı E2E testi vardır (W1).

**Diğer yüzeyler:**

| Yüzey | Değişiklik |
|---|---|
| Admin başlığı, menü, giriş | Sabit "ANAMUR ACİL MEDİKAL…" metinleri branding'den gelir |
| E-posta şablonları | `siteName` zaten parametre. Kaynağı branding olur |
| E-posta gönderen | `X <bildirim@hearingos.com>` ve tenant'ın Reply-To adresi. Kendi gönderen alan adı sonraki faz |
| Yasal metinler | Yeni işletmeye Anamur'un KVKK metni **kopyalanmaz**. Taslak şablon açılır, işletme onaylamadan yayınlanmaz |
| POS (Tauri) | Tek genel "HearingOS POS" kurulumu. İlk açılışta işletme adresi sorulur, tema API'den gelir |
| Anamur'un kurulu POS'u | `com.anamurmedikal.pos` kimliği değişmez. Değişirse Windows onu ayrı uygulama sayar; oturum, etiket şablonları ve yazıcı ayarları kaybolur |
| Müşteri mağazası ve mobil | Bu fazda Anamur'a özel kalır (§17, S1) |

## 7. Lisans modeli

```prisma
enum LicenseStatus { TRIAL ACTIVE SUSPENDED CANCELLED }

model Module {                          // kod registry'sinin DB kopyası (FK hedefi)
  code String @id
  name String
}

model SubscriptionPlan {
  id      String  @id @default(uuid()) @db.Uuid
  code    String  @unique
  name    String
  modules Json                          // { "POS": { "maxRegisters": 2 }, "INVENTORY": {} }
  limits  Json    @default("{}")        // { "maxUsers": 10 }
  active  Boolean @default(true)
}

model Subscription {
  id       String        @id @default(uuid()) @db.Uuid
  tenantId String        @db.Uuid
  planId   String        @db.Uuid
  status   LicenseStatus
  startsAt DateTime
  endsAt   DateTime?                    // null = süresiz
  note     String?
  // DB: tenant başına CANCELLED olmayan en fazla bir satır (kısmi unique)
}

model TenantModule {
  tenantId   String        @db.Uuid
  moduleCode String
  enabled    Boolean       @default(true)
  status     LicenseStatus
  startsAt   DateTime
  endsAt     DateTime?
  planId     String?       @db.Uuid     // null = pakete ek olarak tek tek verildi
  limits     Json          @default("{}")
  @@id([tenantId, moduleCode])
}

model LicenseAuditLog {                 // salt eklemeli, DB tetikleyicisi
  id             String   @id @default(uuid()) @db.Uuid
  tenantId       String   @db.Uuid
  moduleCode     String?
  action         String                 // GRANTED, EXTENDED, PLAN_CHANGED, SUSPENDED…
  before         Json?
  after          Json?
  reason         String
  platformUserId String   @db.Uuid
  createdAt      DateTime @default(now())
}
```

Yetkili kaynak `TenantModule`'dür. Paket seçmek bu satırları üretir; kontrol sırasında paket okunmaz. Böylece paket tanımı değişince mevcut müşterinin hakkı kendiliğinden değişmez.

Etkin durum her istekte hesaplanır:

```text
enabled = false                     → DISABLED   kapalı
status SUSPENDED | CANCELLED        → kapalı
şimdi < startsAt                    → PENDING    kapalı
endsAt yok veya şimdi < endsAt      → ACTIVE     açık
şimdi < endsAt + 7 gün              → GRACE      açık, Admin'de uyarı
sonrası                             → EXPIRED    kapalı, veri durur
bağımlılığı açık değilse            → kapalı, yanıtta eksik modül yazar
```

**API:** her controller `@RequiresModule('POS')` veya `@CoreModule()` taşır. Global `LicenseGuard` denetler ve 403 `MODULE_NOT_LICENSED` döner. İşaretlenmemiş controller varsa uygulama açılmaz; unutulan uç nokta açık kalamaz. `SUPER_ADMIN` bu guard'ı atlayamaz.

**Admin menüsü:** `GET /me/modules` sonucu [nav.ts](admin/lib/nav.ts) girdilerindeki yeni `module` alanıyla süzülür. Bu yalnızca görünümdür, güvenlik sağlamaz.

**Sınırlar:** anahtarlar registry'de tanımlıdır (`maxUsers`, `maxRegisters`, `maxWarehouses`, `monthlyMessages`). Kayıt oluşturulurken, sayaç satırı kilitlenerek denetlenir. Sınır düşürülünce mevcut kayıtlar silinmez, yenisi açılamaz.

**Süre bitince:** hiçbir satır silinmez ya da değiştirilmez; uzatınca modül aynı veriyle açılır. Süresi biten modülün verisi core'daki dışa aktarma ile alınabilir, çünkü işletmenin ticari defter saklama yükümlülüğü lisansla bitmez.

**Yarım kalan satış:** POS yanıtsız kalan satışı aynı `Idempotency-Key` ile yeniden sorar. Bu arada lisans bittiyse ilk istek kaydedilmiş olabilir. Bu nedenle `GET` ile satış sorgulama 24 saat daha açık kalır; yeni satış kapanır.

## 8. Modül kaydı ve bağımlılıklar

`api/src/modules/licensing/module-registry.ts` tek kaynak olur; API, seed ve platform paneli bunu okur.

```text
CORE (her zaman): giriş, kullanıcı, rol, ürün kataloğu, fiyat, temel müşteri kaydı,
                  branding, ayarlar, denetim kaydı, dışa aktarma

INVENTORY ◄── POS
INVENTORY ◄── PURCHASING ──► SUPPLIER_FINANCE
CRM ◄── CUSTOMER_FINANCE
CRM ◄── MESSAGING
CRM ◄── APPOINTMENTS
REPORTING (tek başına; her rapor ayrıca kendi modülünü ister)
```

| Modül | Kapsadığı mevcut kod | Zorunlu bağımlılık | Gerekçe |
|---|---|---|---|
| POS | `pos`, `admin/pos/*`, `admin/sales`, `admin/invoices` | INVENTORY | Satış, stok düşümü ile aynı işlemde |
| INVENTORY | `admin/inventory`, `admin/stock`, `admin/warehouses` | – | |
| PURCHASING | `admin/purchasing` | INVENTORY, SUPPLIER_FINANCE | Fatura onayı hem stoğa hem tedarikçi defterine yazar |
| SUPPLIER_FINANCE | `admin/suppliers`, tedarikçi ödemeleri ve ekstre | – | Faturasız da kullanılabilir |
| CRM | Faz 5 `crm`: profil, cihaz, not, belge, takip | – | |
| CUSTOMER_FINANCE | `accounting`, tahsilat, taksit | CRM | |
| MESSAGING | SMS ve WhatsApp mesajları, şablon, izin | CRM | |
| APPOINTMENTS | `CustomerFollowUp.appointment` | CRM | |
| REPORTING | Stok, POS, satın alma ve müşteri raporları | – | |
| *ECOMMERCE (öneri)* | `cart`, `orders`, `checkout`, `campaigns`, `coupons`, `banners`, `homepage`, `payments` | INVENTORY | Listede yok; bkz. S1 |

Kurallar:

- Lisans verirken bağımlılıklar otomatik eklenir ve yöneticiye gösterilir. Bir bağımlılık, ona dayanan modül açıkken kapatılamaz.
- Guard yalnızca HTTP girişindedir; servisler birbirini serbestçe çağırır. Satışın stok düşmesi lisansa takılıp yarım kalmaz.
- Yumuşak bağ: POS'ta `ON_ACCOUNT` (veresiye) **yeni** satışı CUSTOMER_FINANCE ister. Eski veresiye satışın iadesi lisans bitse de deftere yazılır, yoksa müşteri borcu yanlış kalır.
- Registry testi döngü olmadığını ve her controller'ın geçerli bir koda bağlandığını doğrular.

## 9. Dosya ve belge izolasyonu

| | Public bucket | Private bucket |
|---|---|---|
| İçerik | Ürün görseli, banner, logo, favicon | Müşteri belgesi, içe aktarma dosyası, dışa aktarma paketi |
| Anahtar | `t/{tenantId}/{klasör}/{uuid}.{uzantı}` | `t/{tenantId}/{tür}/{uuid}` |
| Erişim | CDN | Yalnızca API: kayıt RLS altında bulunur, sonra 60 saniyelik imzalı URL |

- Öneki her zaman sunucu ekler; istemcinin `folder` değeri bunun altında kalır (T7).
- Kaydetme ve silmede anahtarın `t/{bağlam.tenantId}/` ile başladığı denetlenir (T6). Öneksiz eski anahtarlar yalnızca Anamur'da, o da mevcut veritabanı satırı üzerinden kabul edilir.
- Mevcut R2 nesneleri **taşınmaz**; URL'leri veritabanında ve müşteri önbelleklerinde kayıtlı.
- `CustomerDocument` Faz 5'te dosyayı `bytea` olarak tutuyor. RLS ile güvenlidir, ama ortak veritabanını ve yedeği büyütür. Private bucket açılınca taşınması önerilir.
- Public görsel tenant'ı UUID ile gösterir, işletme adını değil. Hassas hiçbir şey public bucket'a konmaz.
- R2 CORS ayarına yeni Admin origin'leri eklenmelidir.

## 10. API güvenliği

| Tehdit | Önlem |
|---|---|
| Gövde veya sorguda `tenantId` göndermek | `forbidNonWhitelisted` zaten reddeder. DTO'larda bu alan hiç olmaz; CI bunu denetler |
| A token'ını B'nin host'unda kullanmak | `tid` karşılaştırması ve RLS altında kullanıcı araması: 401 |
| Başka işletmenin UUID'sini denemek | RLS: kayıt yok, 404. 403 dönülmez, varlık sızmaz |
| Başka işletmenin idempotency anahtarıyla satış okumak | `(tenantId, idempotencyKey)` ve RLS |
| Hata mesajından veri sızması | P2002 yalnızca kendi tenant'ında oluşur |
| Gürültülü komşu | Tenant ve IP bazlı istek sınırı, tenant başına iş kotası |
| Platform hesabının ele geçirilmesi | Ayrı secret ve host, zorunlu TOTP, IP kısıtı, salt eklemeli denetim kaydı |
| Bağımlılık veya kod açığıyla SQL çalıştırma | `hos_app` şema değiştiremez, RLS'i kapatamaz, işletme listesini okuyamaz |

`hos_app` rolünü ele geçiren bir saldırgan `set_config` ile tenant değiştirebilir. RLS **unutulan filtreye** karşı güçlü bir korumadır; tam SQL enjeksiyonuna karşı değildir. Ham SQL'in bugünkü gibi yalnızca parametreli `Prisma.sql` ile yazılması kuralı sürmelidir ve `$queryRawUnsafe` lint ile yasaklanmalıdır.

**KVKK:** HearingOS veri işleyen, her işletme veri sorumlusu olur. İşitme cihazı kaydı sağlık verisi sayılabilir. İkinci işletmeden önce veri işleme sözleşmesi ve hukuk görüşü gerekir.

## 11. Platform yönetimi

`platform.hearingos.com`, ayrı Next.js uygulaması ve `/platform/*` API'si. Tenant Admin paketi platform kodu içermez.

```prisma
model PlatformUser { id, email @unique, passwordHash, totpSecret, role (OWNER | SUPPORT), status }
model PlatformAuditLog { id, platformUserId, action, tenantId?, metadata, ip, createdAt }  // salt eklemeli
model TenantUsageDaily { tenantId, day, users, activeUsers, posSales, messages, storageBytes, @@id([tenantId, day]) }
```

| İstenen | Uç nokta | Not |
|---|---|---|
| İşletme oluşturma | `POST /platform/tenants` | Tek işlem: tenant, domain, branding, ayarlar, varsayılan depo, ilk `SUPER_ADMIN`, modüller. Yarım kalırsa `PROVISIONING` durumunda görünür |
| Pasife alma | `POST …/suspend`, `…/activate` | Gerekçe zorunlu. Açık oturumlar dahil anında etkili |
| Bilgi görme | `GET /platform/tenants/:id` | İşletme bilgisi ve sayılar. Müşteri veya satış içeriği **gösterilmez** |
| Modül lisansı, uzatma | `PUT …/modules/:code` | `LicenseAuditLog` aynı işlemde |
| Paket değiştirme | `POST …/change-plan` | Önce farkı gösterir, sonra uygular |
| Abonelik yönetimi | `…/subscriptions` | Ödeme tahsilatı kapsam dışı |
| Kullanım istatistiği | `GET …/usage` | Günlük toplam tablosundan okunur |

Platform personelinin bir işletme adına giriş yapması (impersonation) bu tasarımda bilerek yoktur. Gerekirse işletmenin onayıyla, süreli ve denetim kayıtlı ayrı bir özellik olarak tasarlanmalıdır.

### 11.1 Redis, kuyruk ve arka plan işleri

| Anahtar | Bugün | Yeni |
|---|---|---|
| Ana sayfa | `homepage:page:{id}` | `t:{tenantId}:homepage:page:{id}` |
| İstek sınırı | `throttle:{ad}:{hash}` | `t:{tenantId}:throttle:…` |
| Host çözümleme | – | `host:{hostname}` → tenantId, 60 s. Değişiklikte silinir |
| Lisans | – | `t:{tenantId}:modules`, 60 s. Değişiklikte silinir |
| KolayBi token'ı | Süreç belleği | `t:{tenantId}:kolaybi:token`, şifreli |

Anahtarlar tek `tenantKey()` yardımcısından üretilir. Redis erişilemezse çözümleme veritabanına düşer.

Kuyruk altyapısı eklenmiyor; mevcut outbox tabloları yeterli ve satırları `tenantId` taşıyacak. İşler şöyle çalışır:

```text
her turda: SELECT app_due_tenants('email')   -- SECURITY DEFINER, yalnızca tenantId döndürür
her tenant için: run.run({ tenantId }, async () => await processPending(limit))
```

- Mevcut `processPending`, `claim` ve `expireOne` kodu değişmez.
- Tenant başına tur sınırı, büyük bir kampanyanın diğerlerini bekletmesini önler.
- Bir tenant'ın hatası döngüyü durdurmaz.
- Askıdaki veya lisansı biten işletmenin MESSAGING işi gönderilmez, kuyrukta kalır. Ödeme süresi dolumu gibi stok çözen işler lisansa bakmaz.
- İleride BullMQ gibi bir kuyruk gelirse iş gövdesinde `tenantId` zorunludur.

Log satırlarına `tenantId` eklenir.

## 12. Performans ve büyüme

**Index:** RLS her sorguya `tenantId = …` ekler. Kurallar:

1. Her tabloda `tenantId` ile başlayan en az bir index bulunur. 34 üst tabloda bunu `(tenantId, id)` sağlar.
2. FK indexleri `(tenantId, xId)` olur ve tek kolonlu olanın **yerine** geçer.
3. Liste ekranları için `(tenantId, createdAt)`: `pos_sales`, `orders`, `sales`, `account_transactions`, `inventory_transactions`, `audit_logs`, `notifications`.
4. Kuyruk indexleri (`status, availableAt`) global kalır; iş bulucu fonksiyon tenant'lar arası tarar.
5. `sku`, `slug`, `saleNumber` gibi zaten unique olan alanlardaki ikinci `@@index`'ler gereksizdir, kaldırılır.

`ILIKE` aramaları RLS altında trigram index'ini kullanamayabilir, çünkü operatör leakproof değildir. Bugün böyle bir index yok; önce tenant'a daraltılan tarama yeterlidir. Ürün sayısı büyürse ölçülmelidir.

**Büyüme basamakları:** eşikler tahmin değil, izlenecek göstergelerdir.

| Gösterge | Adım |
|---|---|
| Başlangıç | Tek VPS. PostgreSQL yapılandırması ve bağlantı havuzu elle ayarlanır |
| API'nin ikinci kopyası gerekirse | `SET LOCAL` kullanıldığı için PgBouncer transaction modu uyumludur. Arka plan işleri ayrı süreç olur |
| Veritabanı belleği çalışma kümesine yetmezse | Yönetilen ya da ayrı PostgreSQL sunucusu, raporlar için salt okunur kopya |
| `inventory_transactions`, `audit_logs`, `message_logs` bakımı yavaşlarsa | Tarihe göre bölümleme veya arşiv |
| Tek müşteri kaynakların büyük kısmını kullanırsa ya da sözleşme isterse | Ayrı veritabanı |

**Ayrı veritabanına taşıma:** tasarım bunu açık tutar, bugün kod yazılmaz. Birincil anahtarlar UUID olduğu için çakışmaz, her satır `tenantId` taşır, kodda tenant'lar arası join yoktur, Prisma istemcisi tek noktadan alınır. Gerektiğinde `Tenant.databaseKey` eklenir ve sarmalayıcı doğru istemciyi seçer. Taşıma: işletmeyi salt okunur yap, satırlarını kopyala, toplamları karşılaştır, anahtarı değiştir. Platform tabloları merkezde kalır. Tek istisna global `sequence` kolonlarıdır; yeni veritabanında en büyük değerden devam ettirilir.

**Yedek:** günlük tam yedek bütün işletmeleri birlikte içerir. Tek işletmeyi geri almak için ayrı kopyaya geri yükleyip `tenantId` ile dışa aktarma gerekir. Bu prosedür ikinci işletmeden önce bir kez denenmelidir.

## 13. Tasarım doğrulaması

Varsayımlar; proje veritabanına dokunmadan, silinen bir `postgres:16-alpine` konteynerinde, dört tablolu örnek şema ve Prisma 6.19.3 ile denendi. Projenin migration'ları çalıştırılmadı.

| Deney | Sonuç |
|---|---|
| Docker'ın `POSTGRES_USER` rolü | `rolsuper = t`. `FORCE RLS` açıkken bile bütün satırları gördü |
| Bağlamsız okuma / yazma | 0 satır / RLS hatası |
| B'nin A satırını okuması, güncellemesi, silmesi | `null`, `P2025`, 0 satır |
| B'nin A adına satır yazması | Reddedildi |
| Tek kolonlu FK ile A'nın ürününe bağlanma | **Kabul edildi** |
| Birleşik FK ile aynı deneme | Reddedildi (`P2003`) |
| Birleşik FK'da düz `ON DELETE SET NULL` | `tenantId` de null yapılmaya çalışıldı, silme hata verdi |
| `ON DELETE SET NULL ("productId")` | Doğru çalıştı. `prisma migrate diff` fark görmedi |
| Ham SQL, `include`, iç içe `create`, `upsert`, iki `$transaction` biçimi | Hepsi doğru tenant ile çalıştı; dizi biçimi tek işlem olarak geri alındı |
| İki tenant'tan iç içe 2000 eşzamanlı istek | 0 karışma, 0 hata |
| Tenant sayacı, 40 eşzamanlı kayıt | Tekrarsız, boşluksuz |
| 200.000 satırlı, UPDATE'i yasaklı tabloya sabit varsayılanlı `tenantId` ekleme | 0,6 ms, tablo yeniden yazılmadı. UPDATE ile doldurma reddedildi |

Denenmeyenler: gerçek şemanın tamamı, gerçek veri hacmi, NestJS middleware zinciri, PgBouncer.

## 14. Test senaryoları

Kurulum: bütün E2E testleri iki tenant ile ve **`hos_app` rolüyle** çalışır. CI'daki kullanıcı da superuser olduğundan bu ayrılmazsa izolasyon testleri anlamsız kalır.

| Kod | Negatif test | Beklenen |
|---|---|---|
| I1 | A, B'nin müşterisini id ile, listede, aramada ve CSV'de ister | 404; listede yok |
| I2 | A, B'nin POS satışını id, satış no ve idempotency anahtarıyla ister | 404 |
| I3 | A, B'nin stok, depo, hareket ve raporlarını ister | 404; toplamlara dahil değil |
| I4 | A, B'nin private belgesini indirir; public anahtarını kendi ürününe kaydeder | 404; 400 |
| I5 | A, B kaydına PATCH, DELETE ve iptal/iade yapar | 404; B satırı bayt bayt aynı |
| I6 | A, kendi satışında B'nin `productId`, `customerId`, `registerId`, `warehouseId` değerini kullanır | 404 veya 400; hiçbir satır yazılmaz |
| I7 | A token'ı B host'unda; A refresh token'ı B host'unda | 401 |
| I8 | Bilinmeyen host, IP adresi, doğrulanmamış custom domain | 404 |
| I9 | Gövdede, sorguda ve başlıkta `tenantId` | 400 veya yok sayılır |
| I10 | Aynı `sku`, e-posta, `taxNumber`, `Idempotency-Key` iki tenant'ta | İkisi de başarılı, ayrı kayıtlar |
| I11 | A'nın `SUPER_ADMIN`'i `/platform/*` çağırır, B kullanıcısına rol verir | 401 veya 404 |
| I12 | Arka plan işi iki tenant'ın outbox'ını işler | Her e-posta kendi markası ve adresiyle |
| L1 | Lisanssız modülün her uç noktası, `SUPER_ADMIN` ile | 403 `MODULE_NOT_LICENSED` |
| L2 | Lisans biter, 7 gün geçer, uzatılır | Açık → kapalı → açık. Satır sayıları ve toplamlar değişmez |
| L3 | Bağımlılığı kapatma; döngülü registry | Reddedilir |
| L4 | Sınırda eşzamanlı iki kasa oluşturma | Yalnızca biri başarılı |
| W1 | İki host'a sırayla ve eşzamanlı istek; HTML, favicon ve CSS değişkenleri | Her biri kendi markası |
| W2 | Renk alanına `red;}body{…`, `url(…)`, düşük kontrast; logo olarak dış URL ve SVG | 400 |
| W3 | A, B'nin branding'ini değiştirir | Uç nokta tenant parametresi almaz |

Elle yazılan testlerin kaçırdığını yakalayan yapısal testler:

- **Y1 Katalog:** `pg_class` ve `pg_policies` okunur. `tenantId` taşıyan her tabloda RLS açık, zorlanmış ve politikalı olmalı. `tenantId` taşımayan her tablo açık bir izin listesinde olmalı. Yeni tabloyu unutan PR burada kırılır.
- **Y2 FK:** iki tenant tablosu arasındaki her FK `tenantId` içermeli.
- **Y3 Rota:** Nest'in rota listesi gezilir. `:id` alan her uç nokta A token'ı ve B kaydıyla çağrılır; 2xx yasaktır. Denenemeyen rota gerekçesiyle listelenir.
- **Y4 Modül:** her controller registry'de bir modüle bağlı olmalı.
- **Y5 Rol:** test bağlantısının rolü superuser veya `BYPASSRLS` olamaz.

Mevcut 19 E2E dosyası ve POS testleri değişmeden geçmelidir; "bozulmadı" ölçütü budur.

## 15. Riskler

| Risk | Etki | Önlem |
|---|---|---|
| Uygulama yeniden superuser ile bağlanır | Tam veri sızıntısı, belirti yok | Açılış denetimi, Y5 |
| Yeni tabloya RLS unutulur | O tabloda sızıntı | Y1 |
| Bağlamsız arka plan işi | E-posta ve süre dolumu sessizce durur | Bağlamsız sorgu hata fırlatır; iş başına "son başarılı tur" izlenir |
| Dış servis kimliğinin ortak kalması (T2, T3) | Yanlış işletmeden fatura, yanlış IBAN | İkinci tenant kapısı (§16). Ayarı olmayan tenant'ta özellik kapalıdır, ortam değişkenine düşmez |
| Faz 5 ile şema çakışması | Migration sırası bozulur | Faz 5 tamamlanıp birleşmeden SAAS migration'ı yazılmaz |
| `main`'e push'un otomatik migration çalıştırması; deploy betiğinde yedek adımı yok | Geri dönüşü zor canlı hata | RLS sürümünden önce betiğe yedek adımı, bakım penceresi |
| Uzun rapor 5 saniyelik işlem sınırına takılır | Rapor hatası | Açık `timeout`, rapor testleri |
| Tek VPS | Bir arıza bütün işletmeleri durdurur | Kabul edilen başlangıç riski. Yedek geri yükleme tatbikatı, dış izleme |
| İşletme verisinin hukuki statüsü | KVKK yaptırımı | §10 |

## 16. Uygulama fazları

Her faz tek başına yayınlanabilir ve Anamur'un çalışmasını değiştirmez.

| Faz | İçerik | Çıkış ölçütü |
|---|---|---|
| SAAS-02 Hazırlık | Faz 5'in birleşmesi, `hos_app` rolü, `trust proxy`, deploy öncesi yedek, CI'da iki rol | Mevcut testler `hos_app` ile yeşil |
| SAAS-03 Şema | Platform tabloları, Anamur tenant'ı, 88 tabloya `tenantId` | Sayım ve toplamlar birebir aynı; eski kod çalışıyor |
| SAAS-04 Bağlam | Host çözümleme, `AsyncLocalStorage`, Prisma sarmalayıcı, `tid`, araç ve işlerin bağlamı | POS 1.2.0 ve mobil değişmeden çalışıyor |
| SAAS-05 İzolasyon | Birleşik FK, yeni unique'ler, sayaçlar, RLS | I1–I11, Y1–Y3, Y5 yeşil |
| SAAS-06 Yan kanallar | R2 önekleri, private bucket, Redis anahtarları, tenant ayarları ve gizli bilgiler, T2–T9 | I4, I12 yeşil |
| SAAS-07 Lisans | Registry, guard, menü | L1–L4, Y4 yeşil |
| SAAS-08 White-label | Branding, Admin renk dönüşümü, e-posta, genel POS kurulumu | W1–W3 yeşil |
| SAAS-09 Platform paneli | İşletme açma, lisans, kullanım | Panelden sıfırdan işletme açılabiliyor |
| SAAS-10 Pilot | Test işletmesi, sonra ilk gerçek müşteri | Yedekten tek işletme geri alma denendi, hukuk onayı var |

**İkinci tenant kapısı:** production'da ikinci işletme SAAS-07 ve migration planındaki M7 tamamlanmadan açılmaz. O zamana kadar üründe işletme oluşturan bir ekran ya da komut bulunmaz.

## 17. Karar bekleyen konular

| # | Soru | Öneri |
|---|---|---|
| S1 | Mevcut e-ticaret (mağaza, sipariş, kampanya) istenen dokuz modülün hiçbirine girmiyor | Onuncu modül `ECOMMERCE`; şimdilik yalnızca Anamur'a açık. Diğer işletmelere mağaza satmak ayrı faz |
| S2 | Süresi biten modül tamamen mi kapansın, salt okunur mu olsun? | 7 gün ek süre, sonra kapalı; dışa aktarma açık. Salt okunur daha yumuşaktır, ama her uç noktanın okuma/yazma ayrımını gerektirir |
| S3 | `hearingos.com` ve DNS yönetimi hazır mı? | Wildcard sertifika için DNS API erişimi gerekir. Alan adının sahipliği doğrulanmadı |
| S4 | Aynı kişi iki işletmede tek hesapla mı girsin? | Hayır (K7). Sonradan eklenebilir, sonradan ayırmak zordur |
| S5 | Yeni müşteriler ilk günden e-fatura kesecek mi? | Her işletmenin kendi KolayBi hesabı gerekir; anlaşma koşulları KolayBi'ye sorulmalı |
