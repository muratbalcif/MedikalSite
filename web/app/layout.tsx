import type { Metadata } from "next";
import { DM_Sans, Source_Serif_4 } from "next/font/google";
import { AnnouncementBar } from "@/components/layout/announcement-bar";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { Providers } from "@/components/providers";
import { catalogService } from "@/services/catalog.service";
import { getStorefrontSettings } from "@/services/homepage.service";
import type { SiteConfig } from "@/types/api";
import "./globals.css";

const body = DM_Sans({ subsets: ["latin"], variable: "--font-body" });
const display = Source_Serif_4({
  subsets: ["latin"],
  variable: "--font-display",
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3002",
  ),
  title: {
    default: "ANAMUR ACİL MEDİKAL & ANAMUR İŞİTME MERKEZİ",
    template: "%s | ANAMUR ACİL MEDİKAL & ANAMUR İŞİTME MERKEZİ",
  },
  description: "Anamur Acil Medikal ve Anamur İşitme Merkezi ürün ve hizmetleri",
  openGraph: {
    type: "website",
    locale: "tr_TR",
    siteName: "ANAMUR ACİL MEDİKAL & ANAMUR İŞİTME MERKEZİ",
  },
  twitter: { card: "summary_large_image" },
};

const FALLBACK_CONFIG: SiteConfig = {
  siteName: "ANAMUR ACİL MEDİKAL & ANAMUR İŞİTME MERKEZİ",
  supportEmail: "",
  supportPhone: "",
  address: "",
  privacyUrl: "/gizlilik",
  kvkkUrl: "/kvkk",
  termsUrl: "/kullanim-kosullari",
  bankTransferInfo: { bankName: "", iban: "", accountName: "" },
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Each part has its own fallback so one failing call does not empty the others.
  const [categories, config, settings] = await Promise.all([
    catalogService.categories().catch(() => []),
    catalogService.siteConfig().catch(() => FALLBACK_CONFIG),
    getStorefrontSettings().catch(() => null),
  ]);

  return (
    <html lang="tr">
      <body className={`${body.variable} ${display.variable} antialiased`}>
        <Providers>
          {settings ? <AnnouncementBar settings={settings} /> : null}
          <SiteHeader categories={categories} />
          <main className="mx-auto min-h-[60vh] max-w-7xl px-4 py-6">
            {children}
          </main>
          <SiteFooter
            config={config}
            settings={settings}
            categories={categories}
          />
        </Providers>
      </body>
    </html>
  );
}
