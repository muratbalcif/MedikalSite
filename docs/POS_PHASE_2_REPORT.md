# POS Faz 2 Raporu

Tarih: 2 Ocak 2027. Dal: `feature/pos-phase-2` (`main` üzerinden).
Canlı sunucuya ve canlı veritabanına dokunulmadı. Migration çalıştırılmadı, deploy yapılmadı.

## Durum

Kod tamam; birim testleri, tip denetimi ve derlemeler geçiyor.
**Gerçek PostgreSQL üzerinde deneme yapılmadı**, çünkü yerelde de migration çalıştırılmaması istendi. Eş zamanlı satış, iki aşamalı iade ve kasiyer ayrımı için `api/test/pos-sale.e2e-spec.ts` yazıldı. Bu test henüz hiç çalışmadı. GitHub'daki API CI ve Admin CI iş akışları kapalı olduğu için PR açılınca da kendiliğinden çalışmaz.

## Geliştirilen özellikler

| Alan | Yapılan |
|---|---|
| Ekran | Solda sepet, ortada ürünler, sağda işlemler. Windows uygulaması ve Admin `/pos` aynı ekranı kullanır. 1024 px altında bölümler alt alta gelir |
| Sepet | Görsel, ad, SKU, barkod, adet (düğme, klavye), birim fiyat, satır indirimi, KDV, satır toplamı; altta beş toplam |
| İndirim | Satırda ve sepette yüzde veya tutar. Yüzde, adet değişince yeniden hesaplanır. Yeni toplam uygulanmadan görünür. Sunucudaki %50 sınırı ekranda da denetlenir |
| Ürünler | Ad, marka, model, SKU, barkod araması; kelime sırası, büyük/küçük harf ve Türkçe harf fark etmez. Kategori ağacı alt kategorileri kapsar |
| Barkod | Enter ve Tab. Aynı ürün adedi artırır, birden çok sonuçta seçim açılır, stok aşılınca uyarı verir. Bir düğmeye tıklandıktan sonraki okutma da kaybolmaz |
| Favoriler | Kasa başına, cihazda saklanır |
| Son satılan | O kasanın gerçek satış kayıtlarından; yeni tablo yok |
| Satış geçmişi | Ekran içinde liste, arama, ayrıntı ve iadeye geçiş. Kasiyer yalnız kendi satışlarını görür |
| Kalıcı sepet | Yenileme ve kapanmadan sonra geri gelir; kullanıcı ve kasa başına ayrıdır, satıştan sonra silinir. Müşterinin yalnız kimliği saklanır; ad, telefon ve bakiye saklanmaz |
| Kasa değiştir | Son kasa hatırlanır, üst çubuktan değiştirilir |
| Performans | Arama cihazdaki listede, 150 ms beklemeyle; kartlar 48'er gösterilir, görseller görünürken yüklenir. Mevcut eşitleme korundu |

### Kısayollar

F2, F4, F6, F8, F9 ve Esc eski anlamını korudu. Örnekteki F4 indirim ve F9 tamamla bunlarla çakıştığı için alınmadı.

| Tuş | İş |
|---|---|
| F2 | Ürün arama |
| F3, F4 | Müşteri |
| F6 | Sepet indirimi |
| F7 | Satış geçmişi (yeni) |
| F8 | Ödeme al / böl |
| F9 | İade |
| F10 | Seçili satırın adedini yaz (yeni) |
| F12 | Satışı tamamla; yöntem seçili değilse ödeme penceresini açar |

## Düzeltilen hatalar

1. **Çift satış.** Anahtar istekten önce üretilip kaydedilir. Yanıt gelmezse sepet kilitlenir; aynı anahtar ve aynı içerikle yeniden denenir ya da kaydedilip kaydedilmediği sorulur. Uygulama kapansa da bu soru geri gelir. Aynı anahtar başka içerikle gelirse 409 döner.
2. **İade.** 50+50 iki kart ödemesinde ilk 50 iadesi artık yalnız bir ödemeyi REFUNDED yapar; ikinci iadenin tutarı doğru hesaplanır. Aynı iadenin yeniden denenmesi ikinci iade oluşturmaz.
3. **İndirim kuruşu.** Kalan kuruşlar en büyük kesirli satırlara birer birer dağıtılır. Negatif satır oluşmaz, sıfır tutarlı satır pay almaz, dağıtılan toplam indirime eşittir.
4. **Kasiyer erişimi.** Başkasının satışı numara, kimlik, anahtar ve iade yoluyla da 404 döner. Genel raporlar 403 döner. Yönetici (`pos.register`) ve `SUPER_ADMIN` etkilenmez.
5. **Tamamen indirimli satırın iadesi** artık 0 TL ile yapılabilir; önceden hata veriyordu.

## API değişiklikleri

Yeni uçlar, hepsi `pos.sell` ister:

- `GET /pos/products?ids=&customerId=`: sepetteki ürünlerin güncel fiyat ve stoğu
- `GET /pos/products/recent?registerId=&customerId=`
- `GET /pos/sales/by-key/:key`

Ürün yanıtına `model`, `imageUrl` ve `category.path` eklendi. Var olan alan kaldırılmadı.

Davranışı değişenler:

- Aynı `Idempotency-Key` farklı içerikle 409 döner (önceden eski satışı döndürürdü).
- Kısıtlı kasiyer için yukarıdaki 404 ve 403 yanıtları.
- `categoryId` süzgeci alt kategorileri de getirir.

**Yayın sırası: önce API, sonra POS ve Admin.** Eski POS yeni API ile çalışır. Yeni POS eski API ile son satılanları ve müşteri fiyatlarını okuyamaz.

## Veritabanı değişiklikleri

Yok. Şema değişmedi, migration eklenmedi.

## Değiştirilen dosyalar

- **API** (`api/src/modules/pos/`): `pos.service.ts`, `pos.controller.ts`, `pos-return.service.ts`, `pos-admin.service.ts`, `admin-pos-sales.controller.ts`, `admin-pos-phase5.controller.ts`, `dto/pos.dto.ts`; yeni `pos-cart.util.ts`, `pos-access.util.ts`. Testler: `pos-cart.util.spec.ts`, `admin-pos-phase5.controller.spec.ts` (yeni), var olan üç spec ve `api/test/pos-sale.e2e-spec.ts` (yeni)
- **POS** (`pos/src/`): `PosPage.tsx`, `RegisterSelectPage.tsx`, `App.tsx`, `api/`, `types/api.ts`, `pos-store.ts`, `catalog-store.ts`, `money.ts` ve sepet, müşteri, indirim, ödeme, iade, barkod, arama, satış sonucu bileşenleri; yeni `ProductCatalog`, `SalePanel`, `SaleHistoryModal`, `PendingSaleModal`, `cart-session.ts`, `favorites-store.ts`, `idb.ts`, `cart.ts`, `cart-cases.json` ve testleri
- **Admin**: `app/(pos)/pos/page.tsx`, `app/(admin)/pos/reports/page.tsx`, `lib/nav.ts`
- **Belge**: `docs/pos.md`, bu rapor

## Test sonuçları

| Test | Sonuç |
|---|---|
| API birim testleri | 504 / 504 (70'i POS) |
| POS testleri | 94 / 94 |
| Admin testleri | 36 / 36 |
| `pos-sale.e2e-spec.ts` ve diğer e2e testleri | **Çalıştırılmadı** (migration gerekir) |

İstenen senaryolar:

| Senaryo | Nerede denendi |
|---|---|
| Normal satış, aynı ürün, adet, indirim, KDV | POS ekran testi, API birim testi |
| Ağ kesintisi, çift tıklama, aynı anahtarla farklı içerik | POS ekran testi, API birim testi |
| Aynı anahtarla eş zamanlı istek | Birim testinde yarış taklit edildi; **gerçek veritabanında denenmedi** |
| Tek ödeme, iki kart, iki aşama, tam, fazla iade | API birim testi |
| Sepet: yenileme, kapanma, kullanıcı, kasa, satış sonrası | POS testi |
| Yetki: kendi satışı, başkasınınki, rapor, yönetici | API birim testi |
| İndirim ve kuruş | 500 rastgele sepet (en çok 60 satır, %0–100) ve sunucu ile ekranın ortak kullandığı 10 örnek |

Ekran, tarayıcıda 1366×768, 1024×768 ve 800×1280 boyutlarında, depo dışında tutulan geçici örnek verili bir API ile denendi: okutma, stok uyarısı, kategori, son satılan, yanıtı gelmeyen satış, yenileme, yeniden deneme, kasa değiştirme, geçmiş, ödeme penceresi. Örnek veriler silindi.

## Build sonuçları

- API `nest build`, POS `vite build` (macOS ve Windows hedefi) ve Admin `next build` başarılı.
- POS tip denetimi ve lint temiz. API lint temiz. Admin lint 0 hata; iki `<img>` uyarısı var.
- Admin'de `tsc --noEmit` doğrudan çalıştırılınca beş eski test dosyasında `.ts` uzantısı hatası verir. Bu dalda değişmediler; `next build` geçiyor.

## Bilinen eksikler

- Gerçek PostgreSQL üzerinde eş zamanlılık ve iade denenmedi.
- Windows kurulum dosyası üretilmedi; gerçek Windows bilgisayar, barkod okuyucu ve tablet ile deneme yapılmadı.
- Stok uyarısı satışı ekranda engellemez; kararı satış sırasında sunucu verir.
- Çevrimdışı satış yok. Bağlantı yokken arama ve sepet çalışır.
- Aynı kullanıcı aynı kasayı iki sekmede açarsa son değişen sepet kalır.
- Favoriler cihazdadır; aynı kasanın başka cihazında görünmez.
- İade penceresi yanıt gelmeden kapatılırsa iade anahtarı kaybolur. Fazla iade yine engellenir; yeniden denemeden önce satış ayrıntısına bakılmalıdır.
- Bekleyen satışlar Faz 4 kapsamında olduğu için ekranda gösterilmedi.

## Faz 3'e kalan işler

Faz 3'e başlanmadı. Kapsam ve sıra için [POS_ANALYSIS_REPORT.md](./POS_ANALYSIS_REPORT.md) geçerlidir. Öncesinde:

1. e2e testlerini canlı olmayan bir PostgreSQL üzerinde çalıştırıp geçtiğini görmek (API CI iş akışı kapalı).
2. Windows bilgisayarda ve tablette gerçek okuyucuyla kısa bir deneme.
3. API'yi, ardından Admin ve POS'u yayınlamak (ayrı onayla).
