import { expect, test, type APIRequestContext } from "@playwright/test";
import { e2eApiBase, loginViaUi, requiredEnv } from "./helpers";

type PublicSection = {
  title: string | null;
  data: {
    products?: { name: string; onCampaign?: boolean }[];
    banners?: { title: string }[];
  };
};

async function publicSections(
  request: APIRequestContext,
): Promise<PublicSection[]> {
  const res = await request.get(`${e2eApiBase()}/homepage`);
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { sections: PublicSection[] }).sections;
}

/** The whole job an admin must be able to do without touching code. */
test("admin builds, previews, publishes and restores the homepage", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  // Tall enough that dragging needs no scroll; Playwright grabs the wrong row otherwise.
  await page.setViewportSize({ width: 1500, height: 3000 });
  page.on("dialog", (dialog) => void dialog.accept());
  const stamp = String(Date.now());
  const bannerTitle = `E2E Banner ${stamp}`;
  const shelfTitle = `E2E Vitrin ${stamp}`;
  await loginViaUi(
    page,
    requiredEnv("E2E_ADMIN_EMAIL"),
    requiredEnv("E2E_ADMIN_PASSWORD"),
  );
  const main = page.getByRole("main");

  // Banner
  await page.getByRole("link", { name: "Banner Yönetimi" }).click();
  await main.getByRole("button", { name: "Yeni banner" }).click();
  await main.getByLabel("Başlık", { exact: true }).fill(bannerTitle);
  await main
    .getByLabel("Masaüstü görsel (önerilen 1600×600)", { exact: true })
    .fill("https://example.com/banner.png");
  await main.getByLabel("Buton yazısı").fill("İncele");
  await main.getByLabel("Bağlantı türü").selectOption("URL");
  await main.getByLabel("Adres").fill("/products");
  await main.getByRole("button", { name: "Kaydet" }).click();
  await expect(main.getByText(bannerTitle)).toBeVisible();

  // Campaign with one product
  await page.getByRole("link", { name: "Kampanya Yönetimi" }).click();
  await main.getByRole("button", { name: "Yeni kampanya" }).click();
  await main.getByLabel("Kampanya adı").fill(`E2E Kampanya ${stamp}`);
  await main.getByLabel("Slug (adres)").fill(`e2e-kampanya-${stamp}`);
  await main.getByLabel("Başlangıç").fill("2020-01-01T00:00");
  await main.getByLabel("Bitiş").fill("2099-01-01T00:00");
  await main.getByRole("button", { name: "Kaydet" }).click();
  await main
    .getByRole("row", { name: new RegExp(stamp) })
    .getByRole("link", { name: "Düzenle" })
    .click();
  const add = main.getByRole("button", { name: "Ekle / çıkar" });
  await add.first().click();
  await main.getByLabel("Eklenecek ürünler: ara").fill("tekerlekli");
  await main.getByLabel(/Manuel Tekerlekli Sandalye/).check();
  await main.getByRole("button", { name: "Kampanyaya ekle" }).click();
  await expect(main.getByText("1 ürün kampanyaya eklendi.")).toBeVisible();

  // Showcase with hand-picked products
  await page.getByRole("link", { name: "Ana Sayfa Yönetimi" }).click();
  await main.getByRole("button", { name: /^Ürün Carousel/ }).click();
  await main.getByLabel("Başlık", { exact: true }).fill(shelfTitle);
  await main.getByLabel("Ürün kaynağı").selectOption("MANUAL");
  await main.getByRole("button", { name: "Ekle / çıkar" }).click();
  await main.getByLabel("Ürünler: ara").fill("tekerlekli");
  await main.getByLabel(/Manuel Tekerlekli Sandalye/).check();
  await main.getByRole("button", { name: "Bölümü taslağa kaydet" }).click();
  await expect(main.getByRole("button", { name: "Kaydedildi" })).toBeVisible();

  // Drag it to the top of the page
  const rows = main
    .getByRole("region", { name: "Bölümler" })
    .locator("ol > li");
  await expect(rows.last()).toContainText(shelfTitle);
  await rows.last().dragTo(rows.first(), { targetPosition: { x: 40, y: 4 } });
  await expect(rows.first()).toContainText(shelfTitle);

  // Draft only: visitors do not see it yet
  await main.getByRole("button", { name: "Taslak kaydet" }).click();
  await expect(main.getByText(/Taslak kaydedildi/)).toBeVisible();
  const draftVersion = /sürüm (\d+)/.exec(
    await main.getByText(/Taslak kaydedildi/).innerText(),
  )![1];
  expect((await publicSections(request)).map((s) => s.title)).not.toContain(
    shelfTitle,
  );

  await main.getByRole("button", { name: "Önizle" }).click();
  const preview = page.getByRole("dialog", { name: "Taslak önizleme" });
  await expect(preview.getByTitle("Mağaza önizlemesi")).toHaveAttribute(
    "src",
    /\/preview\/homepage\?token=/,
  );
  await preview.getByRole("button", { name: "Mobil" }).click();
  await preview.getByRole("button", { name: "Kapat" }).click();

  // Publish
  await main.getByRole("button", { name: "Yayınla", exact: true }).click();
  await expect(main.getByText(/^Yayınlandı/)).toBeVisible();
  const live = await publicSections(request);
  expect(live[0]!.title).toBe(shelfTitle);
  expect(live[0]!.data.products).toEqual([
    expect.objectContaining({
      name: "Manuel Tekerlekli Sandalye",
      onCampaign: true,
    }),
  ]);
  expect(
    live.flatMap((s) => s.data.banners ?? []).map((b) => b.title),
  ).toContain(bannerTitle);

  // Delete the showcase, publish, then bring the old version back
  await rows.first().getByRole("button", { name: "Sil" }).click();
  await expect(rows.first()).not.toContainText(shelfTitle);
  await main.getByRole("button", { name: "Yayınla", exact: true }).click();
  await expect
    .poll(async () => (await publicSections(request)).map((s) => s.title))
    .not.toContain(shelfTitle);
  await main.getByRole("button", { name: "Sürüm geçmişi" }).click();
  await main
    .getByRole("row", { name: new RegExp(`^#${draftVersion} `) })
    .getByRole("button", { name: "Geri dön ve yayınla" })
    .click();
  await expect(
    main.getByText("Eski sürüm geri yüklendi ve yayınlandı."),
  ).toBeVisible();
  expect((await publicSections(request))[0]!.title).toBe(shelfTitle);
});
