"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { PublishBar } from "@/components/storefront/publish-bar";
import { SectionFields } from "@/components/storefront/section-fields";
import { StorefrontPage } from "@/components/storefront/storefront-page";
import { usePermissions } from "@/hooks/use-permissions";
import type { Field } from "@/lib/homepage-sections";
import {
  homepageService,
  type HomepageSeo,
  type HomepageSettings,
  type SectionConfig,
} from "@/services/homepage.service";

const SEO_FIELDS: Field[] = [
  {
    key: "title",
    label: "SEO başlığı",
    kind: "text",
    help: "Arama sonuçlarında görünür; 60 karakteri geçmemesi iyi olur.",
  },
  {
    key: "description",
    label: "Meta açıklama",
    kind: "textarea",
    help: "160 karakteri geçmemesi iyi olur.",
  },
  {
    key: "canonicalUrl",
    label: "Canonical adres",
    kind: "link",
    help: "Boş bırakılırsa ana sayfanın kendi adresi kullanılır.",
  },
  { key: "ogTitle", label: "Paylaşım başlığı (Open Graph)", kind: "text" },
  {
    key: "ogDescription",
    label: "Paylaşım açıklaması (Open Graph)",
    kind: "textarea",
  },
  { key: "ogImage", label: "Paylaşım görseli (1200×630)", kind: "image" },
];

const ANNOUNCEMENT_FIELDS: Field[] = [
  { key: "isActive", label: "Üst bilgi şeridini göster", kind: "toggle" },
  {
    key: "items",
    label: "Duyurular",
    kind: "items",
    itemLabel: "Duyuru",
    max: 8,
    empty: { text: "", url: "", icon: "" },
    fields: [
      { key: "text", label: "Metin", kind: "text" },
      { key: "url", label: "Bağlantı (isteğe bağlı)", kind: "link" },
      { key: "icon", label: "İkon", kind: "icon" },
    ],
  },
];

const CONTACT_FIELDS: Field[] = [
  { key: "phone", label: "Telefon", kind: "text" },
  {
    key: "whatsapp",
    label: "WhatsApp numarası",
    kind: "text",
    help: "Ülke koduyla, ör. 90532…",
  },
  { key: "email", label: "E-posta", kind: "text" },
  { key: "address", label: "Adres", kind: "textarea" },
  { key: "footerText", label: "Alt bölüm tanıtım yazısı", kind: "textarea" },
  { key: "instagram", label: "Instagram", kind: "link" },
  { key: "facebook", label: "Facebook", kind: "link" },
  { key: "youtube", label: "YouTube", kind: "link" },
  { key: "x", label: "X", kind: "link" },
];

type Draft = { seo: HomepageSeo; settings: HomepageSettings };

function Card({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <legend className="sr-only">{title}</legend>
      <h3 aria-hidden="true" className="font-semibold">
        {title}
      </h3>
      {children}
    </fieldset>
  );
}

export default function SeoPage() {
  const canEdit = usePermissions().can("site.update");
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["homepage", "state"],
    queryFn: homepageService.get,
  });
  // Null while nothing has been edited, so the form follows the server draft.
  const [edited, setEdited] = useState<Draft | null>(null);
  const draft: Draft | undefined = edited ?? query.data;

  async function flush() {
    if (!edited) return;
    const saved = await homepageService.update({
      seo: edited.seo,
      settings: edited.settings,
    });
    queryClient.setQueryData(["homepage", "state"], saved);
    setEdited(null);
  }

  return (
    <StorefrontPage
      title="SEO ve İçerik Yönetimi"
      description="Ana sayfanın arama motoru bilgileri, üst şerit, iletişim ve sosyal medya. Tanıtım metnini Ana Sayfa Yönetimi’nde “Tanıtım İçeriği” bölümünden düzenleyin."
    >
      <PublishBar
        dirty={edited !== null}
        flush={flush}
        onRestored={() => setEdited(null)}
      />
      {draft ? (
        <fieldset
          disabled={!canEdit}
          className="grid items-start gap-4 lg:grid-cols-2"
        >
          <Card title="Arama motoru (SEO)">
            <SectionFields
              fields={SEO_FIELDS}
              values={draft.seo}
              onChange={(seo) =>
                setEdited({ ...draft, seo: seo as HomepageSeo })
              }
            />
          </Card>
          <div className="space-y-4">
            <Card title="Üst bilgi şeridi">
              <SectionFields
                fields={ANNOUNCEMENT_FIELDS}
                values={draft.settings.announcement}
                onChange={(announcement) =>
                  setEdited({
                    ...draft,
                    settings: {
                      ...draft.settings,
                      announcement:
                        announcement as HomepageSettings["announcement"],
                    },
                  })
                }
              />
            </Card>
            <Card title="İletişim ve sosyal medya">
              <SectionFields
                fields={CONTACT_FIELDS}
                values={draft.settings as SectionConfig}
                onChange={(settings) =>
                  setEdited({
                    ...draft,
                    settings: settings as HomepageSettings,
                  })
                }
              />
            </Card>
          </div>
        </fieldset>
      ) : query.error ? null : (
        <p className="text-sm text-slate-500">Yükleniyor…</p>
      )}
    </StorefrontPage>
  );
}
