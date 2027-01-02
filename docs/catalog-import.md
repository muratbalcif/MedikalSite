# Kaynak katalogdan ürün aktarımı

Tedarikçiden veya izinle alınmış bir CSV/XLSX dosyasını ürün adayına çevirir. **Hiçbir siteye bağlanmaz.** hepsimedikal.com.tr üyelik sözleşmesi (madde 8 ve 9) otomatik veri toplamayı ve içeriğin izinsiz ticari kullanımını yasakladığı için o site taranmaz.

## Akış

1. Dosya yüklenir: `external_product_imports` tablosuna aday kaydı düşer.
2. Aday aktarılır: **pasif, fiyatsız, 0 stoklu** ürün oluşur. Eksik marka ve alt kategoriler gizli olarak açılır.
3. Yönetici fiyat ve stok girip onaylar: ürün POS'ta satışa açılır. Web mağazasında taslak kalır; ürün ekranından ayrıca yayınlanır.

Mevcut ürünlere yazılmaz. Ürün kodu, barkod ya da marka + ad eşleşirse kayıt "Yinelenen" olur. Kaynak fiyatı yalnız `referencePrice` alanında durur; açıklama ve görsel yalnız `rawData` içindedir, ürüne kopyalanmaz.

## Sütunlar

`Ürün Adı`, `Marka`, `Kategori` (`Ana > Alt`), `Kaynak URL`, `Kaynak Ürün No`, `Ürün Kodu`, `Barkod`, `KDV`, `Kaynak Fiyatı`. Diğer sütunlar `rawData` içinde saklanır. Her satırda URL, ürün no, ürün kodu veya barkoddan en az biri olmalıdır. KDV boşsa 20 yazılır; onaydan önce kontrol edin.

## Komutlar

```bash
npm run catalog:import -w anamurmedikal-api -- --file /tam/yol/urunler.csv --source tedarikci
```

`--import` eklenirse adaylar hemen pasif ürüne çevrilir. API imajında aynı komut `node dist/cli/catalog-import.js` ile çalışır; `--categories` dokuz ana kategoriyi ekler (var olana dokunmaz, yeniler gizlidir).
