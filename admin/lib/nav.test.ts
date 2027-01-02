import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, it } from "node:test";
import { findNavItem, NAV_GROUPS, NAV_ITEMS, visibleGroups } from "./nav.ts";

const titles = (groups: { title: string }[]) => groups.map((g) => g.title);

describe("admin menu", () => {
  it("lists each page once, and only pages that exist", () => {
    const hrefs = NAV_ITEMS.map((item) => item.href);
    assert.equal(new Set(hrefs).size, hrefs.length);
    const missing = hrefs.filter(
      (href) =>
        !["(admin)", "(pos)"].some((shell) =>
          existsSync(new URL(`../app/${shell}${href}/page.tsx`, import.meta.url)),
        ),
    );
    assert.deepEqual(missing, []);
  });

  it("gives every page its own name", () => {
    const labels = NAV_ITEMS.map((item) => item.label);
    assert.equal(new Set(labels).size, labels.length);
  });

  it("shows only what the user may open, without empty groups", () => {
    assert.equal(visibleGroups(() => true, false).length, NAV_GROUPS.length);
    assert.deepEqual(titles(visibleGroups(() => false, false)), [
      "Genel Bakış",
      "Sistem Yönetimi",
    ]);
    const buyer = visibleGroups((code) => code === "supplier.report", false);
    assert.deepEqual(
      buyer.find((g) => g.title === "Raporlar")?.items.map((i) => i.href),
      ["/purchasing/reports"],
    );
  });

  it("keeps the office screens from a cashier with a stock permission", () => {
    const can = (code: string | string[]) =>
      ["pos.sell", "pos.read", "stock.read"].includes(String(code));
    assert.deepEqual(titles(visibleGroups(can, true)), [
      "Genel Bakış",
      "Satış ve Sipariş",
      "Sistem Yönetimi",
    ]);
  });

  it("finds the entry of detail pages and of nested addresses", () => {
    const at = (path: string) => findNavItem(path)?.href;
    assert.equal(at("/crm/customers/abc"), "/crm/customers");
    assert.equal(at("/crm/customers/new"), "/crm/customers/new");
    assert.equal(at("/purchasing/reports"), "/purchasing/reports");
    assert.equal(at("/pos/sales/abc"), "/pos/sales");
    assert.equal(at("/customers/abc"), "/customers");
    assert.equal(at("/unknown"), undefined);
  });
});
