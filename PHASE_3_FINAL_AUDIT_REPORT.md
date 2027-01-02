# POS Faz 3 – Son Kontrol ve Güvenlik Denetimi

Tarih: 02.01.2027 · Dal: `feature/pos-phase-3-inventory` (başlangıç: `8899752`)

**Sonuç:** İncelenen ve denenen stok akışları, aşağıdaki düzeltmelerden sonra gerçek PostgreSQL üzerinde geçti. Denetimde canlıda sorun çıkaracak bir hata bulundu (kilitlenme) ve düzeltildi. Faz 3 henüz `main` dalında değildir. Canlıya çıkmadan önce bölüm 13 ve 14'e bakın.

Canlı sunucuya ve canlı veritabanına bağlanılmadı. Deploy ve merge yapılmadı.

**Test ortamı:** Yalnız bu denetim için açılan, yalnız bu bilgisayardan erişilen boş PostgreSQL 16.16 ve Redis 7 container'ları. Migration'dan önce veritabanının boş ve yerel olduğu doğrulandı.

İşaretler: **PASS** geçti · **FAIL** kaldı · **NOT RUN** çalıştırılmadı.

## 1. Kod inceleme sonuçları

| Kontrol | Sonuç |
| --- | --- |
| Miktar ve stok hareketi aynı transaction içinde yazılıyor (`InventoryService.write`) | PASS |
| Stok satırı değişmeden önce kilitleniyor (`SELECT … FOR UPDATE`) | PASS |
| Stok girişi, çıkışı ve düzeltme | PASS |
| Depo, depo kullanıcısı, transfer ve sayım | PASS |
| POS satış ve iade: satışın yapıldığı depo kullanılıyor | PASS |
| Sipariş rezervasyonu ve iptali: rezervasyonun deposu kullanılıyor | PASS |
| Bütün akışlar ürünleri aynı sırada kilitliyor | Denetimde FAIL, düzeltildi: PASS |
| Yetki ve depo erişimi her uçta sunucuda denetleniyor | PASS |

## 2. Migration sonuçları

`20270102200000_warehouses_stock`, Faz 3 öncesi şemaya 2000 ürünlük eski veri konarak denendi.

| Kontrol | Sonuç |
| --- | --- |
| Eski veriyle yükseltme | PASS |
| Miktarlar korundu (2000 satır, toplam 52.988, rezerve 2.000, önce ve sonra aynı özet) | PASS |
| 2000 eski hareket korundu | PASS |
| Bütün eski stoklar Ana Depo'ya bağlandı | PASS |
| Foreign key: olmayan depo reddedildi, stoklu depo silinemedi | PASS |
| Ürün + depo tekilliği, tek varsayılan depo | PASS |
| Eksi stok, eksi rezerve ve stoktan fazla rezerve reddedildi | PASS |
| Eskiden eksi kalmış satır migration'ı durdurmuyor | PASS |
| Yeni izinler yalnız SUPER_ADMIN ve STOCK_MANAGER rollerine eklendi | PASS |
| İkinci `migrate deploy`: bekleyen migration yok | PASS |
| SQL elle ikinci kez çalıştırılırsa hata verir, veri değişmez | PASS |
| Prisma şemasıyla fark | Denetimde FAIL (depo varsayılan değeri), düzeltildi: PASS |
| Canlı verinin kopyasıyla deneme | NOT RUN |

Şema karşılaştırmasında Faz 3 öncesinden kalan üç zararsız fark var: `coupons`, `order_returns`, `shippings` tablolarında `updatedAt` varsayılanı. Dokunulmadı.

Eskiden eksi kalmış bir stok satırı, değeri düzeltilene kadar başka bir değişikliğe izin vermez.

## 3. PostgreSQL test sonuçları

İstenen 14 senaryonun tamamı sahte veritabanı olmadan çalıştırıldı.

| # | Senaryo | Sonuç | Test |
| --- | --- | --- | --- |
| 1 | Stok giriş | PASS | `stock`, `stock-concurrency` |
| 2 | Stok çıkış | PASS | `stock` |
| 3 | Yetersiz stok satışı engelliyor | PASS | `stock`, `stock-concurrency` |
| 4 | Eş zamanlı satışlar | PASS | `stock`, `stock-concurrency` |
| 5 | Aynı satış isteğinin tekrarı | PASS | `pos-sale` |
| 6 | Satış iptali (web siparişi) | PASS | `orders-checkout`, `stock-concurrency` |
| 7 | POS iade | PASS | `stock`, `stock-concurrency` |
| 8 | Hasarlı iade stoğa eklenmiyor | PASS | `stock` |
| 9 | Transfer | PASS | `stock`, `stock-concurrency` |
| 10 | Transfer iptali | PASS | `stock-concurrency` |
| 11 | Sayım | PASS | `stock`, `stock-concurrency` |
| 12 | Sayım sırasında satış | PASS | `stock`, `stock-concurrency` |
| 13 | Depo yetkisi | PASS | `stock` |
| 14 | Kasiyer stok işlemi yapamıyor | PASS | `stock` |

- POS satışını iptal eden bir uç projede yok. POS'ta satış, iade ile geri alınır.
- Admin `/sales` iptalinin gerçek veritabanında kendine ait testi: **NOT RUN**. Kodu incelendi, kilit sırası düzeltildi.
- Varsayılan depo değiştikten sonra ödenmiş siparişin iadesi: **NOT RUN**. Aynı durumda sipariş iptali denendi ve geçti.

## 4. E2E test sonuçları

| Kontrol | Sonuç |
| --- | --- |
| İlk çalıştırma (düzeltmelerden önce) | FAIL: 155 testten 27'si |
| Son hâl, iki yarı ayrı PostgreSQL veritabanı ve ayrı Redis ile | PASS: 18 dosya, 160/160 |
| Son hâl, tek süreçte baştan sona | PASS: 18 dosya, 160/160 (71 sn) |
| Stok testleri art arda 5 kez | PASS: 5 × 14/14 |

İlk çalıştırmadaki 27 hatanın nedenleri:

- 23'ü testin hazır bir banka hesabı beklemesi. Test artık hesabı kendi oluşturuyor.
- 4'ü Faz 2'de eklenen kısmi ürün kodu aramasını bilmeyen eski testler. POS davranışı değiştirilmedi, testler aranan ürünü kontrol ediyor.
- Ayrıca `pos-sale` dosyasının temizlik adımı yeni foreign key'e takılıyordu.

**Ara sıra düşen testler (uygulama hatası değil):** Son hâlin paralel denemelerinden ikisinde, her seferinde farklı testler düştü (zaman aşımı, "socket hang up", beklenmeyen 404). Nedeni: supertest her istekte rastgele bir port açıyor. macOS, başka bir programın `127.0.0.1` üzerinde dinlediği aynı portu açmaya izin veriyor ve istek o programa gidiyor. Bu, uygulamadan bağımsız küçük bir deneyle doğrulandı. Böyle bir hata görülürse testi yeniden çalıştırın. Test veritabanı portunu 49152'nin altında seçmek olasılığı azaltır.

## 5. Transaction güvenliği

| Kontrol | Sonuç |
| --- | --- |
| Bir ürün yetersizse satış, çıkış ve transfer tümüyle geri alınıyor | PASS |
| Stok düşüldükten sonra cari kaydı hata verirse satış ve stok geri alınıyor | PASS |
| Transferde çıkış ve giriş tek transaction içinde | PASS |
| İptal edilen transfer tamamlanamıyor, stok değişmiyor | PASS |
| Aynı stok girişi aynı anda 4 kez gönderilince bir kez işleniyor | Denetimde eksikti (ikinci istek hata alıyordu), düzeltildi: PASS |
| Hareketlerin toplamı stok miktarına eşit | PASS |

## 6. Eş zamanlı satış testleri

| Kontrol | Sonuç |
| --- | --- |
| Son parçalar iki kez satılamıyor, stok eksiye düşmüyor | PASS |
| Web siparişi ve iki POS satışı son parçayı aynı anda istiyor: yalnız biri alıyor | PASS |
| Aynı anda satış, iade, sipariş iptali, admin satışı, iki yönlü transfer ve sayım (12 tur) | Denetimde FAIL, düzeltildi: PASS |

Düzeltmeden önce bu karışık testin ilk çalıştırmasında PostgreSQL 8 kilitlenme (deadlock) bildirdi ve satışlar 500 hatası aldı. Düzeltmeden sonra kilitlenme görülmedi. Hatalı işlemler geri alındığı için stok bozulmuyordu, ama kasiyer satışı tamamlayamazdı.

## 7. Depo yetkilendirmesi

| Kontrol | Sonuç |
| --- | --- |
| Kullanıcı yalnız atandığı depoları görüyor ve değiştiriyor | PASS |
| Kasiyer atanmadığı depodan satış yapamıyor (403) | PASS |
| Kasiyer stok uçlarına erişemiyor (403) | PASS |
| Kasiyer admin stok sayfasında "Bu sayfa için yetkiniz yok" görüyor | PASS |

## 8. API test sonuçları

| Kontrol | Sonuç |
| --- | --- |
| Birim testleri | PASS: 71 dosya, 517/517 |
| Production build | PASS |
| TypeScript, uygulama kodu | PASS |
| TypeScript, eski test dosyaları | FAIL: Faz 3 öncesinden kalan hatalar |
| ESLint, değişen uygulama dosyaları ve yeni testler | PASS |
| ESLint, `security.e2e-spec.ts` | FAIL: önceden kalan 8 hata |
| 2000 ürünlük sayımı tamamlama | PASS: 4,2 sn |

## 9. Admin test sonuçları

| Kontrol | Sonuç |
| --- | --- |
| Birim testleri | PASS: 36/36 |
| ESLint | PASS: 0 hata, 2 eski uyarı |
| Production build | PASS |
| TypeScript, test dosyaları | FAIL: önceden kalan 5 hata (`.ts` uzantılı import) |
| 12 stok sayfası gerçek API ile Chrome'da hatasız açıldı | PASS |
| Giriş, çıkış, transfer ve sayım ekrandan yapıldı, stok veritabanında doğrulandı | PASS |
| Projedeki Playwright testleri (`admin/e2e`) | NOT RUN |

## 10. POS test sonuçları

| Kontrol | Sonuç |
| --- | --- |
| Birim testleri | PASS: 97/97 |
| TypeScript, ESLint, build | PASS |
| Rust testleri (Mac) | PASS: 6/6 |
| Depo seçimi, yetersiz stok uyarısı, eksik stokla satışın durması | PASS |
| Satış seçilen depodan düştü, Ana Depo değişmedi | PASS |
| İade satışın deposuna döndü, hasarlı iade stoğa eklenmedi | PASS |
| Windows uygulaması, barkod okuyucu ve yazıcı | NOT RUN |

POS ekranı, admin içindeki `/pos` adresinden gerçek API ile denendi.

## 11. Düzeltilen hatalar

1. **Kilitlenme:** POS iadesi, sipariş onayı/iptali/iadesi, admin satışı/iptali ve ürün aktarımı stokları farklı sırada kilitliyordu. Hepsi artık aynı sırayı kullanıyor.
2. **Aynı stok belgesi aynı anda iki kez gönderilince** ikinci istek İngilizce bir hata alıyordu. Artık ilk isteğin sonucunu alıyor.
3. **Prisma şeması:** Depo varsayılan değeri her karşılaştırmada sahte fark üretiyordu. Migration dosyası değişmedi.
4. **Testler:** `pos-sale` temizliği, `security` banka hesabı ve iki eski arama beklentisi düzeltildi. `stock-concurrency.e2e-spec.ts` eklendi.

## 12. Kalan sorunlar

- Bir deponun varsayılan yapılması ile pasife alınması aynı ana denk gelirse varsayılan depo pasif kalabilir. Olasılığı düşük, düzeltilmedi.
- 5000 ürünü güncelleyen aktarım ilk ölçümde 24,9 sn sürdü. Her ürün ayrı güncelleniyor.
- Bölüm 8 ve 9'daki eski tip ve lint hataları duruyor.
- API ve Admin CI iş akışları isteğiniz üzerine kapalı, bu testler PR'da kendiliğinden çalışmaz.

## 13. Canlıya çıkışı engelleyen riskler

1. **Faz 3 `main` dalında değil.** PR #21, `feature/pos-phase-2` dalına birleştirildi. `main` yalnız Faz 2'yi içeriyor.
2. **Faz 3 bu denetimin düzeltmeleri olmadan yayınlanmamalı.** `feature/pos-phase-2` dalında Faz 3 var, kilitlenme düzeltmesi yok.
3. **Eski API yeni veritabanıyla stok kaydedemez.** Migration ile yeni API aynı bakım arasında yayınlanmalı.
4. **Canlı verinin kopyasıyla migration denenmedi.**
5. **Windows POS gerçek kasada denenmedi.** `main` dalına giden `pos/**` değişiklikleri POS kurulum dosyasını kendiliğinden derleyip canlı sunucuya gönderir.

## 14. Canlıya geçiş sırası

1. Faz 3'ü ve bu düzeltmeleri `main`'e taşıyan PR'ı incelemek.
2. POS Windows iş akışının merge sonrası ne yapacağına karar vermek. POS, API'den önce yayınlanmamalı.
3. Canlı veritabanını yedeklemek ve yedeğin geri yüklenebildiğini doğrulamak.
4. Yedeğin canlı olmayan bir kopyasında migration'ı denemek, eksi stoklu ürünleri listelemek.
5. Bakım arası: eski API'yi durdurmak, `npx prisma migrate deploy` çalıştırmak, yeni API'yi başlatmak.
6. Toplam stok miktarını öncekiyle karşılaştırmak.
7. Admin'i yayınlamak, depoları ve depo kullanıcılarını tanımlamak.
8. POS'u yayınlamak, tek kasada satış, iade ve hasarlı iade denemek.

Geri dönüş: yalnız eski API'ye dönmek yetmez. Veritabanı da bakım arasındaki yedekten geri yüklenmelidir.
