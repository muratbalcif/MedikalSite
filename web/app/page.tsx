import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import { ProductGrid } from "@/components/ui/product-card";
import { catalogService } from "@/services/catalog.service";
import type { CategoryNode } from "@/types/api";

export const metadata: Metadata = {
  title: "Ana Sayfa",
  description:
    "Anamur Acil Medikal ve Anamur İşitme Merkezi. Medikal ürünler, tıbbi cihazlar, hasta bakım ve işitme çözümleri.",
  alternates: { canonical: "/" },
};

const categoryVisuals: Record<string, { icon: string; tone: string }> = {
  "ortopedi-hareket-destegi": { icon: "♿", tone: "from-sky-50 to-blue-100" },
  "hasta-bakim-urunleri": { icon: "🛏️", tone: "from-cyan-50 to-teal-100" },
  "medikal-cihazlar": { icon: "🩺", tone: "from-indigo-50 to-blue-100" },
  "yara-bakim-pansuman": { icon: "🩹", tone: "from-rose-50 to-orange-100" },
  "medikal-sarf-malzemeleri": { icon: "🧤", tone: "from-slate-50 to-sky-100" },
  "isitme-cihazlari-aksesuarlar": { icon: "🦻", tone: "from-violet-50 to-indigo-100" },
  "solunum-oksijen-cihazlari": { icon: "🫁", tone: "from-teal-50 to-cyan-100" },
  "ilk-yardim-acil-mudahale": { icon: "🧰", tone: "from-amber-50 to-orange-100" },
  "hijyen-kisisel-bakim": { icon: "🧼", tone: "from-emerald-50 to-teal-100" },
  "klinik-hastane-ekipmanlari": { icon: "🏥", tone: "from-blue-50 to-slate-100" },
};

const categoryShelves = [
  { slug: "medikal-cihazlar", title: "Tıbbi Cihazlar", description: "Ölçüm, takip ve tanı cihazları" },
  { slug: "medikal-sarf-malzemeleri", title: "Medikal Sarf Malzemeleri", description: "Günlük sağlık hizmetleri için temel sarf ürünleri" },
  { slug: "ortopedi-hareket-destegi", title: "Ortopedi ve Hareket Desteği", description: "Hareket özgürlüğünü destekleyen ürünler" },
  { slug: "isitme-cihazlari-aksesuarlar", title: "İşitme Cihazları ve Aksesuarları", description: "İşitme sağlığı ve cihaz bakım çözümleri" },
];

function SectionHeading({
  eyebrow,
  title,
  description,
  href,
  action = "Tümünü Gör",
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  href?: string;
  action?: string;
}) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <div>
        {eyebrow ? (
          <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.18em] text-primary">
            {eyebrow}
          </p>
        ) : null}
        <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight text-foreground md:text-[1.8rem]">
          {title}
        </h2>
        {description ? (
          <p className="mt-1.5 max-w-2xl text-sm text-text-secondary md:text-[15px]">
            {description}
          </p>
        ) : null}
      </div>
      {href ? (
        <Link
          href={href}
          className="shrink-0 text-sm font-semibold text-primary transition hover:text-primary-dark"
        >
          {action} <span aria-hidden="true">→</span>
        </Link>
      ) : null}
    </div>
  );
}

function CategoryCard({ category }: { category: CategoryNode }) {
  const visual = categoryVisuals[category.slug] ?? {
    icon: "✚",
    tone: "from-sky-50 to-slate-100",
  };

  return (
    <Link
      href={`/categories/${category.slug}`}
      className="group flex min-w-0 items-center gap-3 rounded-2xl border border-border/80 bg-white p-3 transition duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_12px_28px_rgba(22,50,79,0.08)] sm:flex-col sm:items-stretch sm:p-4"
    >
      <div
        className={`relative flex h-[76px] w-[76px] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br ${visual.tone} sm:h-auto sm:aspect-[16/10] sm:w-full`}
      >
        {category.image ? (
          <Image
            src={category.image}
            alt={category.name}
            fill
            sizes="(max-width:640px) 76px, (max-width:1024px) 25vw, 180px"
            className="object-contain p-2 transition duration-300 group-hover:scale-105"
          />
        ) : (
          <span className="text-4xl sm:text-5xl" aria-hidden="true">
            {visual.icon}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1 sm:pt-1">
        <h3 className="line-clamp-2 text-sm font-bold leading-snug text-foreground sm:min-h-10 sm:text-[15px]">
          {category.name}
        </h3>
        <p className="mt-1 text-xs font-semibold text-primary">
          Ürünleri keşfet <span aria-hidden="true">→</span>
        </p>
      </div>
    </Link>
  );
}

export default async function HomePage() {
  const [banners, categories, featured, campaigns, bestSelling, brands, shelves] =
    await Promise.all([
      catalogService.banners().catch(() => []),
      catalogService.categories().catch(() => []),
      catalogService.featured().catch(() => []),
      catalogService.campaignProducts().catch(() => []),
      catalogService.bestSelling().catch(() => []),
      catalogService.brands().catch(() => []),
      Promise.all(
        categoryShelves.map(async (shelf) => ({
          ...shelf,
          products: await catalogService
            .categoryProducts(shelf.slug, "limit=4&sort=recommended")
            .then((result) => result.items)
            .catch(() => []),
        })),
      ),
    ]);

  const hero = banners[0];
  const medicalCategories = categories.filter((category) =>
    Object.hasOwn(categoryVisuals, category.slug),
  );
  const visibleCategories = medicalCategories.length
    ? medicalCategories
    : categories.filter((category) => !category.children?.length).slice(0, 10);

  return (
    <div className="space-y-12 pb-8 md:space-y-16">
      <section className="relative isolate min-h-[390px] overflow-hidden rounded-[28px] bg-[#123b59] text-white shadow-[0_18px_48px_rgba(18,59,89,0.16)] md:min-h-[430px]">
        {hero?.imageUrl ? (
          <>
            <Image
              src={hero.imageUrl}
              alt={hero.title}
              fill
              priority
              sizes="100vw"
              className="absolute inset-0 -z-20 object-cover"
            />
            <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#0b2d48]/95 via-[#123b59]/85 to-[#123b59]/25" />
          </>
        ) : (
          <>
            <div className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_80%_30%,rgba(74,169,190,0.42),transparent_34%),linear-gradient(115deg,#102f4b_0%,#145675_58%,#1b7890_100%)]" />
            <div className="absolute -right-20 -top-24 -z-10 h-80 w-80 rounded-full border border-white/10 md:h-[460px] md:w-[460px]" />
            <div className="absolute right-8 top-16 -z-10 h-56 w-56 rounded-full border border-white/10 md:right-24 md:top-10 md:h-80 md:w-80" />
          </>
        )}
        <div className="grid min-h-[390px] items-center gap-8 px-6 py-10 md:min-h-[430px] md:grid-cols-[1.15fr_0.85fr] md:px-12 md:py-14">
          <div className="max-w-2xl">
            <p className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-white/90 backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-300" />
              Anamur Acil Medikal & İşitme Merkezi
            </p>
            <h1 className="mt-5 max-w-xl font-[family-name:var(--font-display)] text-4xl font-semibold leading-[1.08] tracking-tight md:text-5xl lg:text-[3.5rem]">
              {hero?.title ?? "Sağlığınız için ihtiyaç duyduğunuz her şey"}
            </h1>
            <p className="mt-4 max-w-lg text-base leading-7 text-white/80 md:text-lg">
              {hero?.subtitle ??
                "Medikal ürünler, tıbbi cihazlar, hasta bakım çözümleri ve işitme sağlığı ürünlerini kolayca keşfedin."}
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link
                href={
                  hero?.linkType === "CATEGORY" && hero.linkValue
                    ? `/categories/${hero.linkValue}`
                    : hero?.linkType === "PRODUCT" && hero.linkValue
                      ? `/products/${hero.linkValue}`
                      : hero?.linkType === "URL" && hero.linkValue
                        ? hero.linkValue
                        : "/products"
                }
                className="inline-flex min-h-12 items-center justify-center rounded-xl bg-white px-5 py-3 text-sm font-bold text-[#123b59] shadow-sm transition hover:bg-sky-50"
              >
                Alışverişe Başla <span className="ml-2" aria-hidden="true">→</span>
              </Link>
              <Link
                href="/categories"
                className="inline-flex min-h-12 items-center justify-center rounded-xl border border-white/35 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/15"
              >
                Kategorileri İncele
              </Link>
            </div>
            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-xs font-medium text-white/75">
              <span>✓ Bireysel ve kurumsal çözümler</span>
              <span>✓ Ürün seçimi desteği</span>
              <span>✓ Güvenli alışveriş</span>
            </div>
          </div>
          <div className="hidden md:grid md:grid-cols-2 md:gap-3">
            {visibleCategories.slice(0, 4).map((category, index) => {
              const visual = categoryVisuals[category.slug] ?? {
                icon: "✚",
                tone: "from-sky-50 to-slate-100",
              };
              return (
                <Link
                  key={category.id}
                  href={`/categories/${category.slug}`}
                  className={`group flex min-h-32 flex-col justify-between rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm transition hover:bg-white/20 ${index === 1 || index === 2 ? "translate-y-5" : ""}`}
                >
                  <span className="text-3xl" aria-hidden="true">{visual.icon}</span>
                  <span className="mt-4 text-sm font-semibold leading-snug text-white">
                    {category.name}
                    <span className="ml-1 opacity-70 transition group-hover:translate-x-1">→</span>
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-3 rounded-2xl border border-border/70 bg-white p-4 sm:grid-cols-3 sm:p-5">
        {[
          ["01", "Geniş ürün seçenekleri", "Medikal ihtiyaçlarınızı tek noktadan keşfedin."],
          ["02", "Bireysel ve kurumsal", "Kişisel ihtiyaçlara ve işletmelere uygun çözümler."],
          ["03", "Destek ve danışmanlık", "Ürün seçimi ve sipariş sürecinde yanınızdayız."],
        ].map(([number, title, description]) => (
          <div key={number} className="flex items-start gap-3 px-2 py-2 sm:px-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-xs font-extrabold text-primary">
              {number}
            </span>
            <div>
              <h2 className="text-sm font-bold text-foreground">{title}</h2>
              <p className="mt-1 text-xs leading-5 text-text-secondary">{description}</p>
            </div>
          </div>
        ))}
      </section>

      {visibleCategories.length > 0 ? (
        <section>
          <SectionHeading
            eyebrow="İhtiyacınıza göre keşfedin"
            title="Ürün Kategorileri"
            description="Aradığınız medikal ürün grubuna kolayca ulaşın."
            href="/categories"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
            {visibleCategories.slice(0, 10).map((category) => (
              <CategoryCard key={category.id} category={category} />
            ))}
          </div>
        </section>
      ) : null}

      {campaigns.length > 0 ? (
        <section className="rounded-[26px] bg-gradient-to-r from-[#eaf4f7] via-[#f3f8fa] to-[#e7f1f4] p-5 md:p-7">
          <SectionHeading
            eyebrow="Fırsatları kaçırmayın"
            title="Kampanyalı Ürünler"
            description="Güncel kampanyaları ve avantajlı ürünleri inceleyin."
            href="/campaigns"
            action="Tüm kampanyalar"
          />
          <ProductGrid products={campaigns.slice(0, 4)} />
        </section>
      ) : null}

      {featured.length > 0 ? (
        <section>
          <SectionHeading
            eyebrow="Sizin için seçtik"
            title="Öne Çıkan Ürünler"
            description="Kataloğumuzdan öne çıkardığımız ürünleri keşfedin."
            href="/products?sort=recommended"
          />
          <ProductGrid products={featured.slice(0, 8)} />
        </section>
      ) : null}

      {shelves.map((shelf) =>
        shelf.products.length > 0 ? (
          <section key={shelf.slug}>
            <SectionHeading
              eyebrow="Kategoriden ürünler"
              title={shelf.title}
              description={shelf.description}
              href={`/categories/${shelf.slug}`}
            />
            <ProductGrid products={shelf.products} />
          </section>
        ) : null,
      )}

      {bestSelling.length > 0 ? (
        <section>
          <SectionHeading
            eyebrow="Çok tercih edilenler"
            title="Çok Satan Ürünler"
            description="Müşterilerin en çok tercih ettiği ürünleri görüntüleyin."
            href="/products?sort=best_selling"
          />
          <ProductGrid products={bestSelling.slice(0, 8)} />
        </section>
      ) : null}

      {brands.length > 0 ? (
        <section className="border-y border-border/70 py-8">
          <SectionHeading
            eyebrow="Birlikte çalıştığımız markalar"
            title="Markalar"
            description="Markalara göre ürünleri inceleyin."
            href="/brands"
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {brands.slice(0, 12).map((brand) => (
              <Link
                key={brand.id}
                href={`/products?brand=${brand.slug}`}
                className="flex min-h-16 items-center justify-center rounded-xl border border-border bg-white px-4 py-3 text-center text-sm font-bold text-text-secondary transition hover:border-primary/40 hover:text-primary"
              >
                {brand.logo ? (
                  <Image
                    src={brand.logo}
                    alt={brand.name}
                    width={130}
                    height={52}
                    className="max-h-10 w-auto object-contain"
                  />
                ) : brand.name}
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section className="overflow-hidden rounded-[26px] bg-[#123b59] px-6 py-8 text-white md:px-10 md:py-10">
        <div className="grid items-center gap-6 md:grid-cols-[1fr_auto]">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-cyan-200">
              Anamur Acil Medikal & İşitme Merkezi
            </p>
            <h2 className="mt-2 font-[family-name:var(--font-display)] text-2xl font-semibold md:text-3xl">
              Aradığınız ürünü bulamadınız mı?
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-white/75">
              Ürün ve ihtiyaçlarınız hakkında bilgi almak için bizimle iletişime geçin.
            </p>
          </div>
          <Link
            href="/products"
            className="inline-flex min-h-12 items-center justify-center rounded-xl bg-white px-5 py-3 text-sm font-bold text-[#123b59] transition hover:bg-sky-50"
          >
            Ürünleri İncele <span className="ml-2" aria-hidden="true">→</span>
          </Link>
        </div>
      </section>
    </div>
  );
}
