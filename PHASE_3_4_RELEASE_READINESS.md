# Faz 3 + Faz 4 Yayın Hazırlığı

Tarih: 2 Ocak 2027 · İncelenen kod: `origin/main` `51a3665`

## Sonuç

| Alan | Sonuç |
|---|---|
| Kod ve migration'lar | **PASS** |
| Birlikte yayına hazırlık (bugün) | **FAIL** |

Kodda yayını engelleyen bir hata bulunmadı. Yayın şu üç koşul tamamlanmadan yapılmamalı:

1. **Canlı verinin kopyasında migration denemesi: NOT RUN.** Canlının bugün hangi sürümde olduğu da bilinmiyor. GitHub'daki son beş "Production Deploy" çalışması başarısız; canlıda ikiden fazla bekleyen migration olabilir.
2. **Yedek ve geri yükleme denemesi: NOT RUN.**
3. **POS kurulum dosyasını sunucuya yükleme: FAIL.** Sunucu, GitHub'ın SSH anahtarını reddediyor (`Permission denied (publickey,password)`).

Yalnızca API, Admin ve Web yayınlanacaksa 1 ve 2 yeterlidir. 3 numara POS yayınını engeller.

Canlı sunucuya ve canlı veritabanına bağlanılmadı. Merge ve deploy yapılmadı.

**Test ortamı:** Yalnızca bu bilgisayardan erişilen, geçici PostgreSQL 16 ve Redis 7. Migration'dan önce veritabanının boş (0 tablo) olduğu doğrulandı. Test sonunda silindi.

## 1. Git ve PR durumu

| PR | İçerik | Durum |
|---|---|---|
| #20 | Faz 2 | `main`e birleşti |
| #21 | Faz 3 | `feature/pos-phase-2` dalına birleşti, `main`e değil |
| #22 | Ürün resimleri | `main`e birleşti |
| #23 | Faz 3 ve denetim düzeltmeleri | `main`e birleşti |
| #24 | Faz 4 | `main`e birleşti |

**Faz 3 ve Faz 4 için birleştirilecek PR kalmadı.** PR #24, bu denetim başlamadan önce GitHub'da birleştirilmiş.

| Kontrol | Sonuç |
|---|---|
| Faz 3 (`8899752`) ve düzeltmeleri (`87f65d8`) Faz 4 dalında | PASS |
| Aynı commit'ler `main`de | PASS |
| Faz 4 dalının içeriği ile `main` birebir aynı | PASS |

## 2. Migration'lar

| Kontrol | Sonuç |
|---|---|
| Sıra: `20270102200000_warehouses_stock`, sonra `20270103090000_purchasing` | PASS |
| Her iki migration dosyası eklendikten sonra değişmedi | PASS |
| Boş veritabanında baştan sona 37/37 | PASS |
| İkinci çalıştırma: bekleyen migration yok | PASS |
| Prisma şemasıyla fark | PASS (Faz 3 öncesinden kalan, zararsız üç `updatedAt` farkı dışında) |
| Canlı verinin kopyası | NOT RUN |

### Eski verinin korunması

Faz 3 öncesi şemaya 2.000 ürünlük veri konuldu ve iki migration tek seferde uygulandı. Gerçek yayın da böyle olacak.

| Kontrol | Sonuç |
|---|---|
| Stok: 2.000 satır, 52.988 adet, 2.000 rezerve; önce ve sonra aynı | PASS |
| 65 eski tablonun eski sütunları satır satır aynı (11 tabloda veri vardı) | PASS |
| Bütün eski stok tek bir depoya bağlandı | PASS |
| Yeni izinler: kasiyer ve ürün yöneticisine hiçbiri verilmedi | PASS |
| Süre | 0,8 saniye |

Veriler yapaydır. Sipariş, fatura ve ödeme tablolarında eski kayıt yoktu.

## 3. Testler

| Kontrol | Sonuç |
|---|---|
| API uçtan uca, gerçek PostgreSQL | PASS 173/173 |
| API birim | PASS 523/523 |
| Admin birim | PASS 38/38 |
| POS birim | PASS 97/97 |
| POS Rust (Mac) | PASS 6/6 |
| Web birim | PASS 17/17 |
| API, Admin, POS ve Web derlemesi | PASS |
| Admin ve POS lint | PASS (Admin'de 2 eski uyarı) |
| Windows'ta POS derlemesi ve testleri (GitHub, PR #23 çalışması) | PASS |
| Gerçek Windows kasa, barkod okuyucu, yazıcı | NOT RUN |
| Projedeki Playwright testleri (`admin/e2e`) | NOT RUN |

Admin ekranları bu turda yeniden tıklanarak denenmedi. Faz 4'te Chrome'da 39/39 geçmişti ve kod o zamandan beri değişmedi.

## 4. Fatura, stok, maliyet ve cari bütünlüğü

Temiz bir veritabanında 30 saniye boyunca, aynı anda 12 istemciyle yaklaşık 4.400 rastgele işlem yapıldı: alış, çift onay, satış, iade, ödeme, ödeme geri alma, iptal, transfer ve stok girişi. Ardından kayıtlar SQL ile denetlendi.

| Kontrol | Uyuşmayan | Sonuç |
|---|---|---|
| Hareketlerin toplamı stoğa eşit | 0 | PASS |
| Eksi stok veya stoktan fazla rezerve yok | 0 | PASS |
| Onaylı her satırın doğru depo, miktar ve maliyetle tek stok hareketi var | 0 | PASS |
| Taslaklar stoğu ve borcu etkilemiyor | 0 | PASS |
| İptallerin ters stok hareketi var | 0 | PASS |
| Belge toplamları satırların toplamına eşit | 0 | PASS |
| Her belge ve ödemenin cari kaydı doğru | 0 | PASS |
| Tedarikçi bakiyesi belgelerden hesaplananla aynı | 0 | PASS |
| Faturadan fazla iade veya ödeme yok | 0 | PASS |
| Alışı olan üründe maliyetsiz satış yok | 0 | PASS |
| Çift onayda yalnızca biri kabul edildi | 325/325 | PASS |
| 500 hatası / kilitlenme | 0 / 0 | PASS |

Denetlenen kayıt: 325 fatura, 204 iade, 526 ödeme, 1.417 cari hareket.

**Maliyet:** Ortalama maliyet ayrı bir hesapla 210 adımda karşılaştırıldı. En büyük fark 0,00005 TL (yuvarlama). **PASS**

## 5. Geriye dönük uyumluluk

Faz 2, Faz 3 ve bugünkü API aynı yeni veritabanına bağlanıp denendi.

| Kontrol | Sonuç |
|---|---|
| Faz 2'nin 270, Faz 3'ün 303 API işleminden kaldırılan veya zorunlu alan eklenen yok | PASS |
| Eski POS isteği (depo bilgisi yok), yeni API | PASS |
| Yeni POS, Faz 2 API'si | **FAIL:** depo bilgisi yüzünden satış reddediliyor (400) |
| Faz 2 API'si, yeni veritabanı: satış, iade, stok değişikliği, admin satışı | PASS |
| Faz 2 API'si, yeni veritabanı: satın alma hareketi olan ürünün stok geçmişi | **FAIL:** 500 |
| Faz 3 API'si, yeni veritabanı: satın alma iadesi kaydı oluştuktan sonra stok hareketleri | **FAIL:** 500 |
| Faz 2 API'si, birden çok depoda stoğu olan ürün | **FAIL:** tek depoyu görüyor; ikinci depoda 50 adet varken satışı reddetti |
| API yanıtlarının içeriği, alan alan karşılaştırma | NOT RUN |

Bunların anlamı:

- **Sıra zorunlu:** önce API, sonra POS.
- **Yayın arası:** Yayın betiği migration'ı eski API çalışırken uygular. Denenen temel satış ve stok işlemleri bu arada çalıştı. Faz 3 raporundaki "eski API yeni veritabanıyla stok kaydedemez" ifadesi bu denemede doğrulanmadı. Yine de yayın, mağaza kapalıyken yapılmalı.
- **Geri dönüş:** Satın alma veya ikinci depo kullanılmaya başladıktan sonra eski API'ye dönmek güvenli değildir. O noktada yedekten dönmek, aradaki kayıtların kaybı demektir; ileri düzeltme tercih edilmelidir.

Ayrıca stok değeri raporu artık son maliyet yerine ortalama maliyeti kullanır. Tutar değişebilir; hata değildir.

## 6. POS Windows Release ne zaman tetiklenir?

| Olay | Derler | Sunucuya yükler |
|---|---|---|
| `main`e giden, `pos/**` veya bu iş akışının dosyasını değiştiren merge | Evet | **Evet** |
| `pos-v*` etiketi | Evet | **Evet** |
| `main` üzerinde elle başlatma | Evet | **Evet** |
| `pos/**` değiştiren PR | Evet | Hayır |
| Yalnızca `api/**`, `admin/**` veya belge değişikliği | Hayır | Hayır |

- **PR #23 (Faz 3)** iş akışını tetikledi. Derleme, testler ve paketleme geçti; sunucuya yükleme başarısız oldu.
- **PR #24 (Faz 4)** tetiklemedi, çünkü `pos/**` değişmedi.
- **Bu raporu ve POS `1.2.0` sürümünü getiren PR tetikler:** PR açılınca yalnızca derler, `main`e birleşince sunucuya yüklemeyi de dener. Yeni API canlıya alınmadan birleştirilmemelidir.
- `main`deki incelenen önceki yayınlar da aynı adımda durdu. Kayıtlı `main` çalışmalarından başarılı olan yok.
- **Dikkat:** SSH anahtarı düzeltilip iş akışı yeniden çalıştırılırsa kurulum dosyası hemen yayınlanır. Bunu yeni API canlıya alınmadan yapmayın.
- POS sürümü 28 Aralık'tan beri `1.1.0` idi; yeni kurulum dosyası eskisinden ayırt edilemiyordu. Bu PR sürümü `1.2.0` yapar.

**"Production Deploy" iş akışı GitHub'da kapalı.** Açılırsa `main`e her birleştirme, migration dahil canlıya alınır. Elle çalıştırmak da aynı işi yapar.

## 7. Önerilen yayın sırası (her adım onayınıza bağlı)

1. Canlıdaki sürümü ve bekleyen migration'ları salt okunur kontrol edin (`npx prisma migrate status`).
2. Yedek alın ve yedeği canlı olmayan bir veritabanına geri yükleyin.
3. Bu kopyada migration'ı deneyin; toplam stok ile sipariş ve fatura sayılarını karşılaştırın.
4. Mağaza kapalıyken API, Admin ve Web'i yayınlayın.
5. Toplam stoğu karşılaştırın; bir satış, bir iade ve küçük bir alış faturası deneyin.
6. Muhasebe kullanıcısını gereken depolara atayın ve tedarikçi açılış borçlarını girin.
7. SSH anahtarını düzeltin, ardından POS `1.2.0` PR'ını birleştirin; birleştirme POS'u yayınlar.
8. Tek bir Windows kasada satış, iade, barkod ve yazıcıyı deneyin; sonra diğer kasalara geçin.

## 8. Engel olmayan bilinen sınırlar

- Aynı malı hem faturayla hem Stok Giriş ekranından girmek stoğu iki kez artırır.
- Admin sol menüsü telefonda kapanmıyor.
- API ve Admin CI kapalı; test sonuçları yereldir.
- PR #24'ten sonra `PHASE_3_FINAL_AUDIT_REPORT.md` içindeki "Faz 3 `main`de değil" ifadesi eskidi; o rapor tarihli bir kayıt olarak değiştirilmedi.
