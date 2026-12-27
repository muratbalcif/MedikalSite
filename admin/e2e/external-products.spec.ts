import { expect, test } from "@playwright/test";
import { loginViaUi, requiredEnv } from "./helpers";

test("admin uploads a catalog, imports a draft and puts it on sale", async ({
  page,
}) => {
  const id = Date.now();
  const name = `E2E Kaynak ${id}`;
  await loginViaUi(
    page,
    requiredEnv("E2E_ADMIN_EMAIL"),
    requiredEnv("E2E_ADMIN_PASSWORD"),
  );
  await page.goto("/imports/external");
  await page.getByLabel("Kaynak adı").fill(`e2e-${id}`);
  await page.getByLabel("CSV veya Excel dosyası").setInputFiles({
    name: "katalog.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `Ürün Adı,Marka,Kategori,Ürün Kodu,Kaynak Fiyatı\n${name},,Diş Hekimliği Malzemeleri > E2E ${id},E2E-${id},50`,
    ),
  });
  await page.getByRole("button", { name: "Dosyayı yükle" }).click();
  await expect(page.getByRole("status")).toContainText("1 yeni kayıt eklendi");

  await page.getByRole("searchbox", { name: "Ürün adı" }).fill(name);
  const row = page.getByRole("row", { name: `${name} seç` });
  await expect(row).toContainText("marka yok");
  await row.getByRole("button", { name: "Düzelt" }).click();
  await page
    .getByRole("textbox", { name: "Marka", exact: true })
    .fill(`E2E Marka ${id}`);
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(row).toContainText("Bekliyor");

  await row.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Seçilenleri aktar (1)" }).click();
  await expect(row).toContainText("İçe aktarıldı");

  await row.getByRole("button", { name: "Fiyat ver ve onayla" }).click();
  await page.getByLabel("Satış fiyatı").fill("149,90");
  await page.getByLabel("Stok").fill("3");
  await page.getByLabel(/şu an gizli/).check();
  await page.getByRole("button", { name: "Onayla ve yayına al" }).click();
  await expect(row).toContainText("Yayında");
});
