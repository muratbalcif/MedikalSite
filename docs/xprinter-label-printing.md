# Xprinter Etiket Yazdırma — Teknik Tasarım

## Amaç

Anamur Medikal'in mevcut Windows masaüstü POS uygulamasına isteğe bağlı bir **Etiket Yazdırma** ekranı eklemek. Ayrı bir Electron/.NET uygulaması veya ikinci bir ürün veritabanı oluşturulmayacak.

## Mevcut mimari

- Monorepo: `muratbalcif/MedikalSite`
- Windows masaüstü: `pos/` workspace — Tauri 2 + React + TypeScript
- Admin: Next.js 15; ortak POS UI paketi `anamurmedikal-pos`
- API: NestJS 11 + Prisma + PostgreSQL
- Mevcut Windows installer: NSIS/MSI; `pos-windows-release.yml`

## Kararlar

1. Etiket ekranı mevcut Tauri POS uygulamasına ayrı bir modül/menü olarak eklenecek.
2. Etiket tasarımı ve yazdırma, ürün/stok yönetiminden bağımsız çalışacak.
3. Ürün kataloğundan ürün seçmek opsiyonel olacak; kullanıcı isterse ürün adı, barkod ve fiyatı elle girebilecek.
4. Excel aktarımı, stok senkronizasyonu ve merkezi şablon senkronizasyonu kapsam dışında. Baskı geçmişi (son 200, bu bilgisayarda) eklendi.
5. İlk yazıcı hedefi fotoğraftaki Xprinter XP-470B. Üretici teknik bilgilerine göre 203 DPI, USB 2.0 ve TSPL-EZD emülasyonu destekleniyor (model varyantı ve firmware gerçek cihazda doğrulanacak).
6. Yazdırma Windows native katmanından yapılacak. Tauri Rust command, Windows spooler üzerinden seçilen yazıcıya RAW TSPL veri gönderecek. WebView içinden doğrudan USB erişimi varsayılmayacak.
7. TSPL üretimi UI'dan ayrılmış, test edilebilir bir TypeScript/Rust servis sınırı arkasında tutulacak.

## MVP kapsamı

- Yazıcıları listeleme ve varsayılan yazıcıyı seçme
- Bağlantı/test etiketi ve feed testi
- Etiket eni/boyu (mm), yön, boşluk ve baskı yoğunluğu ayarları
- Önizlemeli temel tasarım alanı
- Metin, çizgi/kutu ve barkod alanı ekleme
- İlk barkod tipleri: EAN-13 ve Code 128, ayrıca QR
- Manuel veri girişiyle baskı
- İstenirse ürün kataloğundan ürün seçme ve ürün adı/barkod/fiyat alanlarını doldurma
- Kopya sayısı ve toplu baskı
- 203 DPI için mm → dot dönüşümü; güvenli alan ve taşma doğrulaması

## İlk varsayılanlar

- Başlangıç şablonu: 40 × 80 mm, perforeyle 4 parçaya bölünmüş etiket (ürün adı + barkod). Yükseklik etiketin tamamıdır; 1 kopya 4 parça basar. Ölçü ve **Parça sayısı** değiştirilebilir.
- Yazıcı: Xprinter XP-470B.
- Protokol: TSPL.
- Ürün/stok/Excel bağlantıları zorunlu değil.

## Teknik notlar ve doğrulama

- XP-470B model sayfası: https://www.xprintertech.com/xp-470b-1
- Üretici sayfasında 203 DPI ve TSPL-EZD emülasyonu listeleniyor. TSPL komut seti ve Windows RAW spool davranışı gerçek cihazla test edilmeden üretim baskısı başarılı kabul edilmeyecek.
- Barkod baskı kalitesi, gerçek etiket stoğunda test edilip barkod okuyucuyla doğrulanacak.
- Etiket modülü yalnız masaüstü uygulamasında görünür; Admin web POS'ta menüsü yoktur.

## Uygulama aşamaları

1. Tauri Windows yazıcı keşfi + RAW test baskısı
2. TSPL oluşturucu ve birim testleri
3. Etiket editörü ve canlı önizleme
4. Manuel baskı akışı ve gerçek XP-470B doğrulaması
5. Opsiyonel ürün kataloğu entegrasyonu
6. Windows installer, smoke test ve kurulum yönergesi

## Uygulama durumu

Kod tamam; **gerçek XP-470B ile fiziksel baskı henüz doğrulanmadı.** Doğrulama listesi: [pos-windows-smoke-test.md](./pos-windows-smoke-test.md) → LABELS.

| Parça | Yer |
|---|---|
| Yazıcı listesi, RAW gönderim, test etiketi | `pos/src-tauri/src/printing.rs`, `printing_windows.rs` |
| Etiket modeli, barkod, QR, çizim, TSPL | `pos/src/features/labels/{label-model,barcode,qr,label-render,tspl}.ts` |
| Şablon, ayar, geçmiş (localStorage, JSON) | `pos/src/features/labels/label-storage.ts` |
| Baskı kuyruğu | `pos/src/features/labels/label-store.ts` |
| Ekranlar | `pos/src/features/labels/*.tsx` |

- **Etiket tek bir siyah-beyaz görüntü (`BITMAP`) olarak gider.** Önizleme ile baskı aynı noktalardır, Türkçe harfler ve ₺ yazıcı fontuna bağlı değildir ve kullanıcı metni hiçbir TSPL komutuna girmez.
- Test etiketi bilerek farklıdır: yazıcının kendi `TEXT`/`BARCODE` komutlarını kullanır, böylece TSPL desteğini ayrıca sınar.
- "Yazıcıya gönderildi", Windows'un işi yazıcıya teslim ettiği anlamına gelir; etiketin çıktığını kanıtlamaz.
- Yazıcı hatasında kuyruk durur, Windows'taki iş iptal edilir ve kalanlar **Tekrar dene** ile sürer. Hatalı etiket (ör. fiyatsız ürün) atlanır.

## Kurulum ve ilk baskı

1. Xprinter Windows sürücüsünü kurun, yazıcıyı USB ile bağlayıp açın.
2. POS → **Etiket Yönetimi → Etiket Tasarla**: takılı etiketin ölçüsünü seçin.
3. **Yazıcı Ayarları**: yazıcıyı seçin, etiket aralığını girin (çoğu ruloda 2 mm).
4. **Etiket sensörünü ayarla**, ardından **Test etiketi yazdır**. Doğru çıktıysa **Evet, doğru**.
5. Bir ürünle takılı etikete uygun şablonu basın ve barkodu kasa okuyucusuyla okutun.

| Belirti | Çözüm |
|---|---|
| Baskı etiketler arasında kayıyor | Ölçü ve etiket aralığını düzeltin, sensörü yeniden ayarlayın |
| Baskı hep aynı miktarda kayık | Yatay/dikey kaydırma |
| Soluk ya da dağılmış | Koyuluğu artırın/azaltın |
| Ters çıkıyor | Baskıyı 180° çevir |
| Test etiketi yerine komut metni basılıyor ya da hiçbir şey çıkmıyor | Yazıcı TSPL modunda değil ya da yanlış yazıcı seçili |
