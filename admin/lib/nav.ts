export type NavItem = {
  href: string;
  label: string;
  permission?: string | string[];
  /** Small heading inside a long group, shared by consecutive items. */
  section?: string;
  /** Hidden from users whose only role is cashier. */
  notForCashier?: boolean;
};
export type NavGroup = { title: string; items: NavItem[] };

/** Screens of the newer modules, which a cashier never opens. */
const office = (
  href: string,
  label: string,
  permission: string,
  section?: string,
): NavItem => ({ href, label, permission, section, notForCashier: true });

/** Each page stands in one group only. */
export const NAV_GROUPS: NavGroup[] = [
  {
    title: "Genel Bakış",
    items: [{ href: "/dashboard", label: "Genel Bakış" }],
  },
  {
    title: "Satış ve Sipariş",
    items: [
      { href: "/orders", label: "Siparişler", permission: "order.read" },
      { href: "/sales", label: "Satışlar", permission: "sale.read" },
      { href: "/pos", label: "POS · Satış", permission: "pos.sell", section: "Kasa" },
      { href: "/pos/sales", label: "POS · Satışlar", permission: "pos.read", section: "Kasa" },
      { href: "/pos/registers", label: "POS · Kasalar", permission: "pos.read", section: "Kasa" },
      { href: "/pos/download", label: "POS · Windows indir", permission: "pos.sell", section: "Kasa" },
    ],
  },
  {
    title: "Ürün ve Stok Yönetimi",
    items: [
      {
        href: "/catalog",
        label: "Katalog",
        permission: ["product.read", "category.read", "brand.read"],
        section: "Ürün",
      },
      { href: "/products", label: "Ürünler", permission: "product.read", section: "Ürün" },
      { href: "/categories", label: "Kategoriler", permission: "category.read", section: "Ürün" },
      { href: "/brands", label: "Markalar", permission: "brand.read", section: "Ürün" },
      {
        href: "/attribute-templates",
        label: "Teknik Özellik Şablonları",
        permission: "product.read",
        section: "Ürün",
      },
      { href: "/pricing", label: "Fiyatlandırma", permission: "pricing.read", section: "Ürün" },
      {
        href: "/imports",
        label: "Toplu Aktarım",
        permission: ["import.read", "import.create"],
        section: "Ürün",
      },
      office("/inventory", "Stok Genel Bakış", "stock.read", "Stok"),
      office("/inventory/products", "Ürün Stokları", "stock.read", "Stok"),
      office("/inventory/critical", "Kritik Stoklar", "stock.read", "Stok"),
      office("/inventory/movements", "Stok Hareketleri", "stock.read", "Stok"),
      office("/inventory/in", "Stok Giriş", "stock.update", "Stok"),
      office("/inventory/out", "Stok Çıkış", "stock.update", "Stok"),
      office("/inventory/transfers", "Depo Transferleri", "stock.read", "Stok"),
      office("/inventory/counts", "Stok Sayımı", "stock.count", "Stok"),
      office("/inventory/warehouses", "Depolar", "stock.read", "Stok"),
    ],
  },
  {
    title: "Satın Alma ve Tedarik",
    items: [
      office("/purchasing", "Satın Alma Genel Bakış", "purchasing.read"),
      office("/purchasing/suppliers", "Tedarikçiler", "supplier.read"),
      office("/purchasing/invoices", "Alış Faturaları", "purchasing.read"),
      office("/purchasing/invoices/new", "Yeni Alış Faturası", "purchasing.write"),
      office("/purchasing/returns", "Alış İadeleri", "purchasing.read"),
      office("/purchasing/payments", "Tedarikçi Ödemeleri", "supplier.read"),
      office("/purchasing/accounts", "Tedarikçi Cari Hesapları", "supplier.read"),
      office("/purchasing/statement", "Tedarikçi Cari Ekstresi", "supplier.read"),
    ],
  },
  {
    title: "Müşteri Yönetimi",
    items: [
      office("/crm", "CRM Genel Bakış", "customer.read", "Müşteri"),
      office("/crm/customers", "Müşteriler", "customer.read", "Müşteri"),
      office("/crm/customers/new", "Yeni Müşteri", "customer.update", "Müşteri"),
      office("/crm/follow-ups", "Müşteri Takipleri", "customer.followup", "Müşteri"),
      office("/crm/appointments", "Randevular", "customer.appointment", "Müşteri"),
      office("/crm/devices", "Cihaz Takibi", "customer.device.read", "Müşteri"),
      {
        href: "/customers",
        label: "Üyelik ve Aktarım",
        permission: "customer.read",
        section: "Müşteri",
      },
      office("/crm/accounts", "Müşteri Cari Hesapları", "customer.statement", "Cari ve tahsilat"),
      office("/crm/payments", "Tahsilatlar", "customer.statement", "Cari ve tahsilat"),
      office("/crm/credit-sales", "Veresiye Satışlar", "customer.statement", "Cari ve tahsilat"),
      office("/crm/installments", "Taksit Takibi", "customer.statement", "Cari ve tahsilat"),
      office("/crm/overdue", "Gecikmiş Borçlar", "customer.statement", "Cari ve tahsilat"),
      office("/crm/messages", "Mesaj Merkezi", "message.send", "İletişim"),
      office("/crm/templates", "Mesaj Şablonları", "message.read", "İletişim"),
      office("/crm/message-history", "Mesaj Geçmişi", "message.read", "İletişim"),
    ],
  },
  {
    title: "Finans ve Muhasebe",
    items: [
      { href: "/invoices", label: "Faturalar", permission: "invoice.read" },
      { href: "/payments", label: "Ödemeler", permission: "payment.read" },
      { href: "/bank-transfers", label: "Ödeme Doğrulama", permission: "bank_transfer.read" },
      { href: "/collections", label: "Havale Tahsilatları", permission: "accounting.read" },
      { href: "/accounting", label: "Cari Hesap", permission: "accounting.read" },
      { href: "/bank-accounts", label: "Banka Hesapları", permission: "payment.read" },
    ],
  },
  {
    title: "Raporlar",
    items: [
      { href: "/pos/reports", label: "POS · Raporlar", permission: "pos.register" },
      office("/inventory/reports", "Stok Raporları", "stock.report"),
      office("/purchasing/reports", "Satın Alma Raporları", "supplier.report"),
      office("/crm/reports", "Müşteri Raporları", "customer.report"),
      { href: "/finance/reports", label: "Finans Raporları", permission: "accounting.read" },
    ],
  },
  {
    title: "Web Sitesi ve E-Ticaret",
    items: [
      { href: "/storefront/homepage", label: "Ana Sayfa Yönetimi", permission: "site.read" },
      { href: "/banners", label: "Banner Yönetimi", permission: "banner.read" },
      { href: "/storefront/showcases", label: "Vitrin Yönetimi", permission: "site.read" },
      { href: "/storefront/categories", label: "Kategori Vitrini", permission: "site.read" },
      { href: "/storefront/brands", label: "Marka Vitrini", permission: "site.read" },
      { href: "/campaigns", label: "Kampanya Yönetimi", permission: "campaign.read" },
      { href: "/coupons", label: "Kuponlar", permission: "campaign.read" },
      { href: "/storefront/seo", label: "SEO ve İçerik Yönetimi", permission: "site.read" },
      { href: "/legal", label: "Yasal Metinler", permission: ["site.read", "site.update"] },
    ],
  },
  {
    title: "Sistem Yönetimi",
    items: [
      { href: "/notifications", label: "Bildirimler", permission: "notification.read" },
      { href: "/audit", label: "Audit Logs", permission: "audit.read" },
      { href: "/settings", label: "Ayarlar" },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);

/** The entry of a page; of nested addresses the longest one. */
export function findNavItem(pathname: string): NavItem | undefined {
  return NAV_ITEMS.filter((item) =>
    item.href === "/pos"
      ? pathname === "/pos"
      : pathname === item.href || pathname.startsWith(`${item.href}/`),
  ).sort((a, b) => b.href.length - a.href.length)[0];
}

/** What this user may open; a group without such a page is left out. */
export function visibleGroups(
  can: (permission: string | string[]) => boolean,
  onlyCashier: boolean,
): NavGroup[] {
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        !(item.notForCashier && onlyCashier) &&
        (!item.permission || can(item.permission)),
    ),
  })).filter((group) => group.items.length);
}
