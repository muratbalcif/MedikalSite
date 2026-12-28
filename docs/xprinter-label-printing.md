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
4. Excel aktarımı, stok senkronizasyonu, baskı geçmişi ve merkezi şablon senkronizasyonu MVP kapsamı dışında/opsiyonel.
5. İlk yazıcı hedefi fotoğraftaki Xprinter XP-470B. Üretici teknik bilgilerine göre 203 DPI, USB 2.0 ve TSPL-EZD emülasyonu destekleniyor (model varyantı ve firmware gerçek cihazda doğrulanacak).
6. Yazdırma Windows native katmanından yapılacak. Tauri Rust command, Windows spooler üzerinden seçilen yazıcıya RAW TSPL veri gönderecek. WebView içinden doğrudan USB erişimi varsayılmayacak.
7. TSPL üretimi UI'dan ayrılmış, test edilebilir bir TypeScript/Rust servis sınırı arkasında tutulacak.

## MVP kapsamı

- Yazıcıları listeleme ve varsayılan yazıcıyı seçme
- Bağlantı/test etiketi ve feed testi
- Etiket eni/boyu (mm), yön, boşluk ve baskı yoğunluğu ayarları
- Önizlemeli temel tasarım alanı
- Metin, çizgi/kutu ve barkod alanı ekleme
- İlk barkod tipleri: EAN-13 ve Code 128; QR sonraki küçük iterasyonda
- Manuel veri girişiyle baskı
- İstenirse ürün kataloğundan ürün seçme ve ürün adı/barkod/fiyat alanlarını doldurma
- Kopya sayısı ve toplu baskı
- 203 DPI için mm → dot dönüşümü; güvenli alan ve taşma doğrulaması

## İlk varsayılanlar

- Önerilen başlangıç şablonu: 40 × 30 mm; kullanıcı değiştirebilir.
- Yazıcı: Xprinter XP-470B.
- Protokol: TSPL.
- Ürün/stok/Excel bağlantıları zorunlu değil.

## Teknik notlar ve doğrulama

- XP-470B model sayfası: https://www.xprintertech.com/xp-470b-1
- Üretici sayfasında 203 DPI ve TSPL-EZD emülasyonu listeleniyor. TSPL komut seti ve Windows RAW spool davranışı gerçek cihazla test edilmeden üretim baskısı başarılı kabul edilmeyecek.
- Barkod baskı kalitesi, gerçek etiket stoğunda test edilip barkod okuyucuyla doğrulanacak.
- İlk sürüm sadece Windows Tauri build'de gerçek baskı sunacak; Admin web POS tarafında tasarım/önizleme sunulsa bile native yazdırma komutu yoksa baskı düğmesi gösterilmeyecek.

## Uygulama aşamaları

1. Tauri Windows yazıcı keşfi + RAW test baskısı
2. TSPL oluşturucu ve birim testleri
3. Etiket editörü ve canlı önizleme
4. Manuel baskı akışı ve gerçek XP-470B doğrulaması
5. Opsiyonel ürün kataloğu entegrasyonu
6. Windows installer, smoke test ve kurulum yönergesi
