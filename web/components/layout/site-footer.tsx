import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import type { CategoryNode, SiteConfig } from "@/types/api";
import type { StorefrontSettings } from "@/types/homepage";

/** Only legal pages an admin has actually written are linked. */
const OPTIONAL_LEGAL_PATHS: Record<string, string> = {
  "distance-sales": "/mesafeli-satis-sozlesmesi",
  returns: "/iade-ve-degisim",
};

function Column({
  title,
  links,
}: {
  title: string;
  links: { href: string; label: string }[];
}) {
  return (
    <nav aria-label={title}>
      <h2 className="mb-3 font-bold text-white">{title}</h2>
      <ul className="space-y-2.5 text-sm">
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className="hover:text-white hover:underline">
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Contact({
  icon,
  href,
  children,
}: {
  icon: string;
  href?: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-2.5">
      <Icon name={icon} className="mt-0.5 h-4 w-4 shrink-0" />
      {href ? (
        <a
          href={href}
          className="[overflow-wrap:anywhere] hover:text-white hover:underline"
        >
          {children}
        </a>
      ) : (
        <span>{children}</span>
      )}
    </li>
  );
}

export function SiteFooter({
  config,
  settings,
  categories,
}: {
  config: SiteConfig;
  settings: StorefrontSettings | null;
  categories: CategoryNode[];
}) {
  const phone = settings?.phone || config.supportPhone;
  const email = settings?.email || config.supportEmail;
  const address = settings?.address || config.address;
  const social = [
    { label: "Instagram", href: settings?.instagram },
    { label: "Facebook", href: settings?.facebook },
    { label: "YouTube", href: settings?.youtube },
    { label: "X", href: settings?.x },
  ].filter((link) => link.href);

  return (
    <footer className="mt-12 bg-navy text-slate-200">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:grid-cols-2 lg:grid-cols-[1.3fr_1fr_1fr_1fr_1.2fr]">
        <div>
          <Image
            src="/brand-wordmark.png"
            alt="ANAMUR ACİL MEDİKAL ve İŞİTME MERKEZİ"
            width={1429}
            height={594}
            sizes="220px"
            className="h-20 w-auto rounded-xl bg-white object-contain p-2"
          />
          {settings?.footerText ? (
            <p className="mt-4 text-sm leading-6">{settings.footerText}</p>
          ) : null}
          {social.length ? (
            <ul className="mt-4 flex flex-wrap gap-2">
              {social.map((link) => (
                <li key={link.label}>
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex rounded-full border border-white/30 px-3 py-1.5 text-xs font-semibold hover:bg-white hover:text-navy"
                  >
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <Column
          title="Kurumsal"
          links={[
            { href: config.kvkkUrl, label: "KVKK Aydınlatma Metni" },
            { href: config.privacyUrl, label: "Gizlilik Politikası" },
            { href: config.termsUrl, label: "Kullanım Koşulları" },
            ...(settings?.legalPages ?? []).flatMap((page) =>
              OPTIONAL_LEGAL_PATHS[page.slug]
                ? [{ href: OPTIONAL_LEGAL_PATHS[page.slug], label: page.title }]
                : [],
            ),
          ]}
        />
        <Column
          title="Kategoriler"
          links={[
            ...categories.slice(0, 6).map((category) => ({
              href: `/categories/${category.slug}`,
              label: category.name,
            })),
            { href: "/categories", label: "Tüm Kategoriler" },
          ]}
        />
        <Column
          title="Müşteri Hizmetleri"
          links={[
            { href: "/account", label: "Hesabım" },
            { href: "/account/orders", label: "Siparişlerim" },
            { href: "/account/favorites", label: "Favorilerim" },
            { href: "/campaigns", label: "Kampanyalar" },
            { href: "/login", label: "Giriş Yap" },
            { href: "/hesap-silme", label: "Hesabı Sil" },
          ]}
        />
        <div>
          <h2 className="mb-3 font-bold text-white">İletişim</h2>
          <ul className="space-y-2.5 text-sm">
            {phone ? (
              <Contact
                icon="phone"
                href={`tel:${phone.replace(/[^\d+]/g, "")}`}
              >
                {phone}
              </Contact>
            ) : null}
            {settings?.whatsapp ? (
              <Contact
                icon="chat"
                href={`https://wa.me/${settings.whatsapp.replace(/\D/g, "")}`}
              >
                WhatsApp ile yazın
              </Contact>
            ) : null}
            {email ? (
              <Contact icon="mail" href={`mailto:${email}`}>
                {email}
              </Contact>
            ) : null}
            {address ? <Contact icon="pin">{address}</Contact> : null}
          </ul>
        </div>
      </div>
      <div className="border-t border-white/15">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-4 text-xs sm:flex-row sm:justify-between">
          <p>
            © {new Date().getFullYear()} ANAMUR ACİL MEDİKAL & ANAMUR İŞİTME
            MERKEZİ
          </p>
          <p>Ödeme yöntemi: Banka Havalesi / EFT</p>
        </div>
      </div>
    </footer>
  );
}
