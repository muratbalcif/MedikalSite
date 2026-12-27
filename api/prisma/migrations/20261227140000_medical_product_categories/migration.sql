-- Idempotent medical product category catalog for Anamur Medikal.
-- Existing categories and products are preserved; categories are upserted by slug.

INSERT INTO "categories" ("id", "parentId", "name", "slug", "sortOrder", "active", "updatedAt")
VALUES
  (gen_random_uuid(), NULL, 'Ortopedi ve Hareket Desteği', 'ortopedi-hareket-destegi', 10, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), NULL, 'Hasta Bakım Ürünleri', 'hasta-bakim-urunleri', 11, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), NULL, 'Medikal Cihazlar', 'medikal-cihazlar', 12, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), NULL, 'Yara Bakım ve Pansuman', 'yara-bakim-pansuman', 13, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), NULL, 'Medikal Sarf Malzemeleri', 'medikal-sarf-malzemeleri', 14, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), NULL, 'İşitme Cihazları ve Aksesuarları', 'isitme-cihazlari-aksesuarlar', 15, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), NULL, 'Solunum ve Oksijen Cihazları', 'solunum-oksijen-cihazlari', 16, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), NULL, 'İlk Yardım ve Acil Müdahale', 'ilk-yardim-acil-mudahale', 17, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), NULL, 'Hijyen ve Kişisel Bakım', 'hijyen-kisisel-bakim', 18, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), NULL, 'Klinik ve Hastane Ekipmanları', 'klinik-hastane-ekipmanlari', 19, true, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "parentId" = NULL,
  "sortOrder" = EXCLUDED."sortOrder",
  "active" = true,
  "updatedAt" = CURRENT_TIMESTAMP;

INSERT INTO "categories" ("id", "parentId", "name", "slug", "sortOrder", "active", "updatedAt")
SELECT gen_random_uuid(), parent."id", child."name", child."slug", child."sortOrder", true, CURRENT_TIMESTAMP
FROM (
  VALUES
    ('ortopedi-hareket-destegi', 'Tekerlekli Sandalye', 'tekerlekli-sandalye', 1),
    ('ortopedi-hareket-destegi', 'Yürüteç ve Walker', 'yurutec-walker', 2),
    ('ortopedi-hareket-destegi', 'Baston ve Koltuk Değneği', 'baston-koltuk-degnegi', 3),
    ('ortopedi-hareket-destegi', 'Dizlik ve Dirseklik', 'dizlik-dirseklik', 4),
    ('ortopedi-hareket-destegi', 'Bileklik ve El Destekleri', 'bileklik-el-destekleri', 5),
    ('ortopedi-hareket-destegi', 'Bel ve Sırt Korseleri', 'bel-sirt-korseleri', 6),
    ('ortopedi-hareket-destegi', 'Boyunluk ve Boyun Destekleri', 'boyunluk-boyun-destekleri', 7),
    ('ortopedi-hareket-destegi', 'Varis Çorabı', 'varis-corabi', 8),

    ('hasta-bakim-urunleri', 'Hasta Yatakları', 'hasta-yataklari', 1),
    ('hasta-bakim-urunleri', 'Havalı Yataklar', 'havali-yataklar', 2),
    ('hasta-bakim-urunleri', 'Hasta Taşıma Liftleri', 'hasta-tasima-liftleri', 3),
    ('hasta-bakim-urunleri', 'Tuvalet ve Banyo Sandalyeleri', 'tuvalet-banyo-sandalyeleri', 4),
    ('hasta-bakim-urunleri', 'Hasta Yemek Masaları', 'hasta-yemek-masalari', 5),
    ('hasta-bakim-urunleri', 'Yatak Koruyucular', 'yatak-koruyucular', 6),
    ('hasta-bakim-urunleri', 'Pozisyonlama Destekleri', 'pozisyonlama-destekleri', 7),

    ('medikal-cihazlar', 'Tansiyon Aletleri', 'tansiyon-aletleri', 1),
    ('medikal-cihazlar', 'Ateş Ölçerler', 'ates-olcerler', 2),
    ('medikal-cihazlar', 'Oksimetreler', 'oksimetreler', 3),
    ('medikal-cihazlar', 'Şeker Ölçüm Cihazları', 'seker-olcum-cihazlari', 4),
    ('medikal-cihazlar', 'Nebülizatörler', 'nebülizatorler', 5),
    ('medikal-cihazlar', 'Stetoskoplar', 'stetoskoplar', 6),
    ('medikal-cihazlar', 'EKG Cihazları', 'ekg-cihazlari', 7),
    ('medikal-cihazlar', 'Tartı ve Boy Ölçerler', 'tarti-boy-olcerler', 8),

    ('yara-bakim-pansuman', 'Gazlı Bez ve Kompres', 'gazli-bez-kompres', 1),
    ('yara-bakim-pansuman', 'Sargı ve Bandajlar', 'sargi-bandajlar', 2),
    ('yara-bakim-pansuman', 'Yara Örtüleri', 'yara-ortuleri', 3),
    ('yara-bakim-pansuman', 'Flaster ve Medikal Bantlar', 'flaster-medikal-bantlar', 4),
    ('yara-bakim-pansuman', 'Pansuman Setleri', 'pansuman-setleri', 5),
    ('yara-bakim-pansuman', 'Antiseptik ve Dezenfektanlar', 'antiseptik-dezenfektanlar', 6),
    ('yara-bakim-pansuman', 'Dikiş ve Yara Kapatma Ürünleri', 'dikis-yara-kapatma-urunleri', 7),

    ('medikal-sarf-malzemeleri', 'Muayene Eldivenleri', 'muayene-eldivenleri', 1),
    ('medikal-sarf-malzemeleri', 'Maske ve Koruyucu Ekipman', 'maske-koruyucu-ekipman', 2),
    ('medikal-sarf-malzemeleri', 'Enjektör ve İğneler', 'enjektor-igneler', 3),
    ('medikal-sarf-malzemeleri', 'Serum ve İnfüzyon Setleri', 'serum-infuzyon-setleri', 4),
    ('medikal-sarf-malzemeleri', 'Kateter ve Sonda', 'kateter-sonda', 5),
    ('medikal-sarf-malzemeleri', 'İdrar Torbaları', 'idrar-torbalari', 6),
    ('medikal-sarf-malzemeleri', 'Önlük ve Bone', 'onluk-bone', 7),
    ('medikal-sarf-malzemeleri', 'Tek Kullanımlık Sarf', 'tek-kullanimlik-sarf', 8),

    ('isitme-cihazlari-aksesuarlar', 'Kulak Arkası İşitme Cihazları', 'kulak-arkasi-isitme-cihazlari', 1),
    ('isitme-cihazlari-aksesuarlar', 'Kulak İçi İşitme Cihazları', 'kulak-ici-isitme-cihazlari', 2),
    ('isitme-cihazlari-aksesuarlar', 'İşitme Cihazı Pilleri', 'isitme-cihazi-pilleri', 3),
    ('isitme-cihazlari-aksesuarlar', 'Filtre ve Koruyucular', 'isitme-filtre-koruyucular', 4),
    ('isitme-cihazlari-aksesuarlar', 'Dom ve Kulak Uçları', 'dom-kulak-uclari', 5),
    ('isitme-cihazlari-aksesuarlar', 'Temizleme ve Bakım Ürünleri', 'isitme-temizleme-bakim', 6),
    ('isitme-cihazlari-aksesuarlar', 'İşitme Cihazı Şarj Üniteleri', 'isitme-cihazi-sarj-uniteleri', 7),

    ('solunum-oksijen-cihazlari', 'Oksijen Konsantratörleri', 'oksijen-konsantratorleri', 1),
    ('solunum-oksijen-cihazlari', 'CPAP Cihazları', 'cpap-cihazlari', 2),
    ('solunum-oksijen-cihazlari', 'BiPAP Cihazları', 'bipap-cihazlari', 3),
    ('solunum-oksijen-cihazlari', 'Oksijen Tüpleri ve Regülatörler', 'oksijen-tup-regulator', 4),
    ('solunum-oksijen-cihazlari', 'Solunum Devreleri ve Maskeler', 'solunum-devre-maskeleri', 5),
    ('solunum-oksijen-cihazlari', 'Solunum Cihazı Aksesuarları', 'solunum-cihazi-aksesuarlari', 6),

    ('ilk-yardim-acil-mudahale', 'İlk Yardım Çantaları', 'ilk-yardim-cantalari', 1),
    ('ilk-yardim-acil-mudahale', 'İlk Yardım Setleri', 'ilk-yardim-setleri', 2),
    ('ilk-yardim-acil-mudahale', 'Turnike ve Kanama Durdurucular', 'turnike-kanama-durdurucular', 3),
    ('ilk-yardim-acil-mudahale', 'Ateller', 'ateller', 4),
    ('ilk-yardim-acil-mudahale', 'Soğuk ve Sıcak Kompresler', 'soguk-sicak-kompresler', 5),
    ('ilk-yardim-acil-mudahale', 'Acil Müdahale Ekipmanları', 'acil-mudahale-ekipmanlari', 6),

    ('hijyen-kisisel-bakim', 'Hasta Bezleri', 'hasta-bezleri', 1),
    ('hijyen-kisisel-bakim', 'Yatak Koruyucu ve Alt Açma', 'yatak-koruyucu-alt-acma', 2),
    ('hijyen-kisisel-bakim', 'Cilt Bakım Ürünleri', 'cilt-bakim-urunleri', 3),
    ('hijyen-kisisel-bakim', 'Ağız ve Vücut Bakımı', 'agiz-vucut-bakimi', 4),
    ('hijyen-kisisel-bakim', 'Dezenfeksiyon ve Temizlik', 'dezenfeksiyon-temizlik', 5),
    ('hijyen-kisisel-bakim', 'Bakım Yardımcıları', 'bakim-yardimcilari', 6),

    ('klinik-hastane-ekipmanlari', 'Muayene Masaları', 'muayene-masalari', 1),
    ('klinik-hastane-ekipmanlari', 'Sedye ve Taşıma Ekipmanları', 'sedye-tasima-ekipmanlari', 2),
    ('klinik-hastane-ekipmanlari', 'Serum Askıları', 'serum-askilari', 3),
    ('klinik-hastane-ekipmanlari', 'Paravan ve Separatörler', 'paravan-separatorler', 4),
    ('klinik-hastane-ekipmanlari', 'Doktor Tabureleri', 'doktor-tabureleri', 5),
    ('klinik-hastane-ekipmanlari', 'Medikal Dolap ve Arabalar', 'medikal-dolap-arabalar', 6),
    ('klinik-hastane-ekipmanlari', 'Muayene Lambaları', 'muayene-lambalari', 7)
) AS child("parentSlug", "name", "slug", "sortOrder")
JOIN "categories" AS parent ON parent."slug" = child."parentSlug"
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "parentId" = EXCLUDED."parentId",
  "sortOrder" = EXCLUDED."sortOrder",
  "active" = true,
  "updatedAt" = CURRENT_TIMESTAMP;
