# Faz 5 – Müşteri Yönetimi, Cari Hesap ve İletişim Merkezi

Tarih: 2 Ocak 2027 · Dal: `feature/phase-5-customer-crm` · Temel: `5236c7d`

**Durum:** Geliştirme ve testler tamamlandı; gerçek SMS/WhatsApp gönderimi yok. Değişiklikler commit edilmedi. Production'a bağlanılmadı, canlıda migration çalıştırılmadı, gerçek mesaj gönderilmedi.

## 1. Tamamlanan özellikler

| Alan | Yapılan |
|---|---|
| Müşteri | Otomatik numara (`MUS-00001`), bireysel/kurumsal, ekleme, düzenleme, detay, arşiv, not, etiket, belge. Ad, e-posta, numara ve her biçimde telefonla arama. Aynı telefonda uyarı; bilinçli onay olmadan kaydetmez |
| Cihaz | Marka, model, seri no, sağ/sol/çift, garanti, fiyat, beş durum, ilgili kasa satışı |
| Takip ve randevu | İstenen bütün türler, sorumlu, sonuç, sonraki tarih, erteleme ve görev geçmişi. Gecikenler ayrı görünür |
| Cari hesap | Bakiye, gecikmiş borç, açık belgeler ve ekstre. Hareket silinmez; düzeltme ters kayıtla yapılır |
| Veresiye | Müşteri bazında açık/kapalı, limit ve vade. Bireysel müşteriler de kullanabilir |
| Tahsilat | Kısmi, tam ve fazla ödeme; otomatik veya elle dağıtım; geri alma. Çift tıklama ve tekrar eden istek bir kez işlenir |
| Taksit | Kuruşu kuruşuna bölme, beş durum, yaklaşan ve geciken listesi, plan iptali |
| Raporlar | 14 rapor ve cari ekstre; Excel ve yazdırma penceresinden PDF. Toplamlar sunucuda hesaplanır |
| Mesaj | Şablon, değişken, önizleme, onay, zamanlama, kuyruk, geçmiş, yeniden deneme ve kanal bazında izin |
| Hatırlatma | Vade, garanti ve bakım için personele görev. Varsayılan kapalı; müşteriye mesaj göndermez |

Sağlık verisi alanı yoktur. İlgili formlarda tanı ve test sonucu yazılmaması için uyarı vardır.

## 2. Mimari kararlar

- Müşteri, mevcut `User` kaydıdır. Yeni müşteri tablosu açılmadı; ek bilgiler `CustomerProfile` tablosundadır.
- Cari defter, mevcut `AccountTransaction` tablosudur. Tahsilat da bu deftere yazar; ikinci bir cari yoktur.
- Açık borç tek bir sorgudan hesaplanır ve ayrıca saklanmaz. Açık borçların toplamı her zaman bakiyeye eşittir.
- Bütün tutarlar `Decimal`. Para işlemleri transaction içinde ve müşteri kilidiyle yapılır.
- Web siparişinin borcu ekranda görünür, fakat mevcut sipariş ödeme akışından tahsil edilir.

## 3. Prisma modelleri

Yeni: `CustomerProfile`, `CustomerPayment`, `CustomerPaymentAllocation`, `CustomerInstallment`, `CustomerDevice`, `CustomerFollowUp`, `CustomerNote`, `CustomerDocument`, `CustomerConsent`, `MessageTemplate`, `MessageLog`, `CrmSettings`.

Genişletilen: `User.customerNumber`; `AccountTransaction.date`, `dueDate`, `sequence`; `AdminRoleCode.SALES`.

## 4. Migration dosyaları

| Dosya | İçerik |
|---|---|
| `20270103100000_sales_role` | `SALES` rolü |
| `20270103110000_customer_crm` | Tablolar, müşteri numaraları, defter sırası, şablonlar, yetkiler |

İkisi de yalnız ekleme yapar. İzole PostgreSQL'de boş ve dolu veritabanında denendi. 89 cari hareket ve 57 kullanıcı içeren kopyada kayıtlar ve toplam tutar birebir aynı kaldı; ikinci çalıştırma değişiklik yapmadı.

## 5. Endpointler

Hepsi `/api/v1/admin/crm` altındadır; yetki sunucuda denetlenir.

| Endpoint | Yetki |
|---|---|
| `GET overview`, `staff`, `customers`, `customers/duplicates`, `customers/:id`, `customers/:id/sales`, `customers/:id/timeline` | `customer.read` |
| `POST customers`, `PATCH customers/:id` | `customer.update` |
| `POST customers/:id/archive`, `unarchive` | `customer.archive` |
| `GET accounts`, `debts`, `payments`, `customers/:id/account`, `statement`, `installments` | `customer.statement` |
| `POST payments` | `customer.payment` |
| `POST payments/:id/reverse`, `PUT customers/:id/credit`, `POST customers/:id/installments`, `…/:debtId/cancel` | `customer.credit` |
| `GET devices` · `POST customers/:id/devices`, `PATCH devices/:id` | `customer.device.read` · `customer.device.write` |
| `GET/POST follow-ups`, `PATCH follow-ups/:id`, `history`, `complete`, `cancel`; müşteri notları ve belgeleri | `customer.followup` |
| `GET appointments` | `customer.appointment` |
| `GET reports/:kind`, `reports/:kind/excel` | `customer.report` |
| `GET messages`, `message-templates`, `settings`, `customers/:id/consents` | `message.read` |
| `POST messages/preview`, `messages`, `messages/:id/cancel`, `retry`, `customers/:id/consents` | `message.send` |
| `POST message-templates`, `PUT message-templates/:id` | `message.template.manage` |
| `PUT settings`, `POST follow-ups/auto` | `message.settings.manage` |

Kasa: `GET /pos/customers/:id/account` (`pos.sell`), `POST /pos/customers/:id/payments` (`customer.payment`). Satış isteğine isteğe bağlı `dueDate` eklendi. Cari düzeltme ve ters kayıt için mevcut `/admin/accounting` uçları kullanılır.

## 6. Yönetim ekranları

"Müşteri Yönetimi" menüsünde istenen 15 sayfanın tamamı vardır. Müşteri detayında Genel Bilgiler, Satışlar, Cari Hesap, Cihazlar, Takip Geçmişi, Randevular, Mesajlar ve Notlar sekmeleri bulunur.

Menüde iki ad değişti, sayfalar aynı çalışır: eski "Müşteriler" artık **Üyelik ve Aktarım**, eski "Tahsilatlar" artık **Havale Tahsilatları**.

## 7. POS entegrasyonu

- Müşteri seçimi isteğe bağlıdır; müşterisiz satış değişmedi.
- Seçilen müşterinin bakiyesi, açık borçları ve veresiye durumu görünür.
- Nakit, kart, havale ve veresiye aynı satışta birlikte kullanılabilir; vade girilebilir.
- Yetkili personel kasadan borç tahsil edebilir.

## 8. Mesaj sağlayıcı mimarisi

Sağlayıcı, kanal bazında ortam değişkeniyle seçilir: `MESSAGE_SMS_PROVIDER`, `MESSAGE_WHATSAPP_PROVIDER`. Bugün `none` ve `mock` vardır. `mock` hiçbir şey göndermez ve production'da reddedilir.

- Mesaj önce kuyruğa yazılır, arka planda gönderilir. Aynı istek ikinci kez mesaj oluşturmaz.
- Yalnız sağlayıcının kesin reddettiği geçici hatalar en çok üç kez denenir. Sonucu belirsiz gönderim kendiliğinden tekrarlanmaz; müşteriye iki mesaj gitmesin diye kullanıcıya bırakılır.
- "Teslim edildi" durumu üretilmez.
- Ticari ileti, kayıtlı izin yoksa gönderilmez. İzin gönderim anında yeniden denetlenir.
- Anahtarlar yalnız sunucuda tutulacak şekilde tasarlandı.

## 9. Yetkilendirme

| İstenen rol | Sistemdeki rol | Kapsam |
|---|---|---|
| SUPER_ADMIN | `SUPER_ADMIN` | Tümü |
| ACCOUNTING | `ACCOUNTING` | Cari, tahsilat, veresiye, rapor |
| CUSTOMER_SERVICE | `CUSTOMER_MANAGER` (mevcut rol) | Müşteri, cihaz, takip, mesaj; cari yok |
| SALES | `SALES` (yeni) | Müşteri, satış, tahsilat, takip |
| CASHIER | `POS_CASHIER` | Mevcut kasa işleri ve müşteri seçimi; yönetim ekranı yok |

Spesifikasyondaki `customer.write` yerine mevcut `customer.update` kullanıldı.

## 10. Test sonuçları

| Test | Sonuç |
|---|---|
| API birim | 544 / 544 |
| API uçtan uca, gerçek PostgreSQL ve Redis | 203 / 203 (30'u CRM) |
| POS | 101 / 101 |
| Admin · Web | 38 / 38 · 17 / 17 |
| Chrome'da gerçek API ile yönetim ekranları | 94 / 94 denetim |
| Tip denetimi, lint (değişen dosyalar), Admin derlemesi | Hatasız |

**İlk denemelerde düşen testler.** Tam API paketinin ilk üç çalıştırmasında her seferinde farklı 1–2 test düştü. Ölçümde, testlerin rastgele seçtiği portların bu bilgisayardaki başka programlarla (Android Studio, Unity gibi) çakıştığı görüldü: 40.000 denemede 19 kez yanıt başka programdan geldi. Testler yalnız çalıştırma sırasında `::1` adresine yönlendirilince iki tam tur da 203/203 geçti. Bir bildirim testi (`STOCK_AVAILABLE`) port çakışmasıyla açıklanmıyor; bir kez düştü, sonraki turlarda geçti, nedeni kesinleşmedi.

**Testlerin yakalayıp düzelttirdikleri**

- Arama adresleri loglandığı için müşteri telefonu günlüğe düşüyordu. API günlüğü artık sorgu metnini yazmıyor.
- 100.000 cari harekette borç ekranları 15 saniye sürüyordu; 1,8 saniyeye indi. Eski ve yeni sonuç birebir aynı.
- Tamamlanan takipten doğan yeni görevin geçmişi eksikti.
- Ekstrede İngilizce sistem metinleri görünüyordu.

## 11. Bilinen eksikler

1. **Gerçek SMS/WhatsApp sağlayıcısı yok.** Firma seçilince bağlantısı yazılmalı.
2. **Teslim bilgisi yok.** Sağlayıcıdan teslim bildirimi alınmıyor.
3. **İYS bağlantısı yok.** İzinler yalnız bu sistemde kayıtlı; İYS'ye elle bildirilmeli.
4. **Telefon ekranı:** yönetim panelinin sabit sol menüsü telefonda içeriği daraltıyor. Bütün panelde böyle; 768 piksel ve üstü düzgün.
5. **Kasa ekranı** yalnız otomatik testlerle denendi; Windows'ta ve gerçek kasada denenmedi.
6. Playwright `authenticated.spec.ts` menü adına göre güncellendi, çalıştırılmadı.
7. Belgeler veritabanında saklanır (en fazla 5 MB); yedek boyutunu büyütür.
8. 100.000 harekette borç ekranları yaklaşık 2 saniye sürer. Kayıt sayısı bunu çok aşarsa özet tablo gerekir.

## 12. Canlıya geçiş gereksinimleri

1. Canlı veritabanının yedeğini alın ve geri yüklemeyi deneyin.
2. Önce API'yi migration ile, sonra Admin'i, en son POS'u yayınlayın. Yeni POS eski API'de cari hesabı gösteremez.
3. `pos/` değişiklikleri `main` dalına girince POS sürüm yayını başlar; öncesinde sürüm numarası artırılmalı.
4. Mesaj sağlayıcılarını seçim yapılana kadar `none` bırakın.
5. Satış personeline `SALES` rolünü verin. Mevcut rollerin yetkilerini gözden geçirin.
6. Mevcut müşterilerin veresiye izni ve vadesini ayarlayın. Bireysel müşterilerde veresiye varsayılan kapalıdır.
7. KVKK aydınlatma metni ve İYS süreci için hukuk danışmanınızın onayını alın.
