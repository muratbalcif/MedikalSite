export type NavItem = {
  href: string;
  label: string;
  permission?: string | string[];
  /** Consecutive items with the same group share a heading in the sidebar. */
  group?: string;
  /** Hidden from users whose only role is cashier. */
  notForCashier?: boolean;
};

/** The entry of a page; of nested addresses the longest one. */
export function findNavItem(pathname: string): NavItem | undefined {
  return NAV_ITEMS.filter((item) =>
    item.href === "/pos"
      ? pathname === "/pos"
      : pathname === item.href || pathname.startsWith(`${item.href}/`),
  ).sort((a, b) => b.href.length - a.href.length)[0];
}

const STOREFRONT = "Mağaza Yönetimi";
const PRODUCTS = "Ürün Yönetimi";
const STOCK = "Stok Yönetimi";

const purchasingItem = (path: string, label: string, permission: string) => ({
  href: `/purchasing${path}`,
  label,
  permission,
  group: "Satın Alma",
  notForCashier: true,
});

const crmItem = (path: string, label: string, permission: string) => ({
  href: `/crm${path}`,
  label,
  permission,
  group: "Müşteri Yönetimi",
  notForCashier: true,
});

const stockItem = (path: string, label: string, permission: string) => ({
  href: `/inventory${path}`,
  label,
  permission,
  group: STOCK,
  notForCashier: true,
});

export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard" },
  {
    href: "/storefront/homepage",
    label: "Ana Sayfa Yönetimi",
    permission: "site.read",
    group: STOREFRONT,
  },
  {
    href: "/banners",
    label: "Banner Yönetimi",
    permission: "banner.read",
    group: STOREFRONT,
  },
  {
    href: "/campaigns",
    label: "Kampanya Yönetimi",
    permission: "campaign.read",
    group: STOREFRONT,
  },
  {
    href: "/storefront/showcases",
    label: "Vitrin Yönetimi",
    permission: "site.read",
    group: STOREFRONT,
  },
  {
    href: "/storefront/categories",
    label: "Kategori Vitrini",
    permission: "site.read",
    group: STOREFRONT,
  },
  {
    href: "/storefront/brands",
    label: "Marka Vitrini",
    permission: "site.read",
    group: STOREFRONT,
  },
  {
    href: "/storefront/seo",
    label: "SEO ve İçerik Yönetimi",
    permission: "site.read",
    group: STOREFRONT,
  },
  {
    href: "/catalog",
    label: "Katalog",
    permission: ["product.read", "category.read", "brand.read"],
    group: PRODUCTS,
  },
  {
    href: "/products",
    label: "Ürünler",
    permission: "product.read",
    group: PRODUCTS,
  },
  {
    href: "/attribute-templates",
    label: "Teknik Özellik Şablonları",
    permission: "product.read",
    group: PRODUCTS,
  },
  {
    href: "/categories",
    label: "Kategoriler",
    permission: "category.read",
    group: PRODUCTS,
  },
  {
    href: "/brands",
    label: "Markalar",
    permission: "brand.read",
    group: PRODUCTS,
  },
  {
    href: "/imports",
    label: "Toplu Aktarım",
    permission: ["import.read", "import.create"],
    group: PRODUCTS,
  },
  stockItem("", "Stok Genel Bakış", "stock.read"),
  stockItem("/products", "Ürün Stokları", "stock.read"),
  stockItem("/movements", "Stok Hareketleri", "stock.read"),
  stockItem("/in", "Stok Giriş", "stock.update"),
  stockItem("/out", "Stok Çıkış", "stock.update"),
  stockItem("/warehouses", "Depolar", "stock.read"),
  stockItem("/transfers", "Depo Transferleri", "stock.read"),
  stockItem("/counts", "Stok Sayımı", "stock.count"),
  stockItem("/critical", "Kritik Stoklar", "stock.read"),
  stockItem("/reports", "Stok Raporları", "stock.report"),
  purchasingItem("", "Satın Alma Genel Bakış", "purchasing.read"),
  purchasingItem("/suppliers", "Tedarikçiler", "supplier.read"),
  purchasingItem("/invoices", "Alış Faturaları", "purchasing.read"),
  purchasingItem("/invoices/new", "Yeni Alış Faturası", "purchasing.write"),
  purchasingItem("/returns", "Alış İadeleri", "purchasing.read"),
  purchasingItem("/payments", "Tedarikçi Ödemeleri", "supplier.read"),
  purchasingItem("/accounts", "Cari Hesaplar", "supplier.read"),
  purchasingItem("/statement", "Cari Ekstre", "supplier.read"),
  purchasingItem("/reports", "Satın Alma Raporları", "supplier.report"),
  crmItem("", "CRM Genel Bakış", "customer.read"),
  crmItem("/customers", "Müşteriler", "customer.read"),
  crmItem("/customers/new", "Yeni Müşteri", "customer.update"),
  crmItem("/follow-ups", "Müşteri Takipleri", "customer.followup"),
  crmItem("/devices", "Cihaz Takibi", "customer.device.read"),
  crmItem("/appointments", "Randevular", "customer.appointment"),
  crmItem("/accounts", "Müşteri Cari Hesapları", "customer.statement"),
  crmItem("/payments", "Tahsilatlar", "customer.statement"),
  crmItem("/credit-sales", "Veresiye Satışlar", "customer.statement"),
  crmItem("/installments", "Taksit Takibi", "customer.statement"),
  crmItem("/overdue", "Gecikmiş Borçlar", "customer.statement"),
  crmItem("/messages", "Mesaj Merkezi", "message.send"),
  crmItem("/templates", "Mesaj Şablonları", "message.read"),
  crmItem("/message-history", "Mesaj Geçmişi", "message.read"),
  crmItem("/reports", "Müşteri Raporları", "customer.report"),
  { href: "/pricing", label: "Fiyatlandırma", permission: "pricing.read" },
  { href: "/orders", label: "Siparişler", permission: "order.read" },
  { href: "/sales", label: "Satışlar", permission: "sale.read" },
  { href: "/pos", label: "POS · Satış", permission: "pos.sell" },
  { href: "/pos/download", label: "POS · Windows indir", permission: "pos.sell" },
  { href: "/pos/registers", label: "POS · Kasalar", permission: "pos.read" },
  { href: "/pos/sales", label: "POS · Satışlar", permission: "pos.read" },
  { href: "/pos/reports", label: "POS · Raporlar", permission: "pos.register" },
  { href: "/invoices", label: "Faturalar", permission: "invoice.read" },
  { href: "/customers", label: "Üyelik ve Aktarım", permission: "customer.read" },
  { href: "/payments", label: "Ödemeler", permission: "payment.read" },
  {
    href: "/bank-accounts",
    label: "Banka Hesapları",
    permission: "payment.read",
  },
  {
    href: "/bank-transfers",
    label: "Ödeme Doğrulama",
    permission: "bank_transfer.read",
  },
  { href: "/accounting", label: "Cari Hesap", permission: "accounting.read" },
  {
    href: "/collections",
    label: "Havale Tahsilatları",
    permission: "accounting.read",
  },
  {
    href: "/finance/reports",
    label: "Finans Raporları",
    permission: "accounting.read",
  },
  { href: "/coupons", label: "Kuponlar", permission: "campaign.read" },
  {
    href: "/notifications",
    label: "Bildirimler",
    permission: "notification.read",
  },
  { href: "/audit", label: "Audit Logs", permission: "audit.read" },
  { href: "/legal", label: "Yasal Metinler", permission: ["site.read", "site.update"] },
  { href: "/settings", label: "Ayarlar" },
];
