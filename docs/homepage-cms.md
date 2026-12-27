# Ana sayfa yönetimi (Homepage CMS)

Mağazanın ana sayfası, üst bilgi şeridi, iletişim bilgileri ve SEO alanları admin panelindeki **Mağaza Yönetimi** grubundan yönetilir.

## Nasıl çalışır

- **Taslak:** `homepages` ve `homepage_sections` satırlarıdır. Paneldeki her kayıt buraya yazılır; ziyaretçi görmez.
- **Yayın:** `POST /admin/homepage/publish`, taslağın tamamını değişmez bir JSON olarak `homepage_revisions` tablosuna yazar. Bu işlem tek transaction içindedir. Ziyaretçi yalnız `activeRevisionId` ile işaretli sürümü görür.
- **Geri dönüş:** Eski sürüm taslağa yüklenir, istenirse aynı anda yeni sürüm olarak yayınlanır. Eski kayıtlar silinmez.
- **İlk yayından önce:** API, koddaki başlangıç sayfasını verir (`homepage-defaults.ts`). Seed çalıştırmak gerekmez.
- **Önizleme:** Panel 30 dakikalık bir jeton alır ve mağazanın `/preview/homepage` sayfasını iframe içinde açar. Bu jeton oturum açmaya yaramaz.
- **Cache:** Girişsiz ziyaretçinin yanıtı Redis'te 60 saniye tutulur. Anahtar sürüm kimliğini içerir, bu yüzden yayın anında görünür. Giriş yapmış müşteri her zaman kendi fiyatını görür.

Taslağa bağlı **olmayan** kayıtlar: ürünler, fiyatlar, stoklar, kategoriler, markalar, bannerlar ve kampanyalar. Bunlardaki değişiklik en geç 60 saniyede mağazaya yansır.

## Yetkiler

Okuma `site.read`, değiştirme ve yayın `site.update` ister. Banner, kampanya, kategori ve marka ekranları kendi yetkilerini kullanır. Görsel yüklemek için `product.update` gerekir.

## Yeni bölüm tipi eklemek

1. `api/src/modules/homepage/section-registry.ts`: ayar şeması.
2. `web/components/homepage/section-registry.tsx`: bileşen.
3. `admin/lib/homepage-sections.ts`: panel alanları.

Migration gerekmez. Mağaza bilmediği tipi atlar.

## Ortam değişkenleri (build sırasında)

| Değişken | Uygulama | Amaç |
| --- | --- | --- |
| `ADMIN_ORIGIN` | web | Önizlemeyi iframe içinde açabilecek admin adresi. Varsayılan: `https://admin.anamurmedikalisitme.com` |
| `NEXT_PUBLIC_SITE_URL` | admin | Önizlemenin açılacağı mağaza adresi |

## Canlıya alma sırası

1. Veritabanı yedeği alın.
2. `npx prisma migrate deploy` (yalnız yeni tablo, kolon ve boş ikon alanlarını doldurma; silme yok).
3. API, web ve admin imajlarını **birlikte** yayınlayın.
4. Panelde telefon, e-posta, adres ve WhatsApp bilgilerini doldurun, önizleyin, yayınlayın.
