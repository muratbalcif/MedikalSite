"use client";

import { SECTION_DEFINITIONS, sectionLabel } from "@/lib/homepage-sections";
import { fromLocalInput, toLocalInput } from "@/lib/local-datetime";
import type { HomepageSection } from "@/services/homepage.service";
import { SectionFields, TextField, Toggle } from "./section-fields";

const legend = "text-xs font-bold uppercase tracking-wide text-slate-500";

/** Right-hand panel: every setting of one section. */
export function SectionEditor({
  section,
  onChange,
}: {
  section: HomepageSection;
  onChange: (section: HomepageSection) => void;
}) {
  const definition = SECTION_DEFINITIONS[section.type];
  const set = (patch: Partial<HomepageSection>) =>
    onChange({ ...section, ...patch });

  return (
    <div className="space-y-6">
      <fieldset className="min-w-0 space-y-3">
        <legend className={legend}>Genel</legend>
        <TextField
          label="Yönetimdeki adı"
          help="Yalnız bu panelde görünür."
          value={section.name}
          maxLength={200}
          required
          onChange={(name) => set({ name })}
        />
        <TextField
          label="Başlık"
          value={section.title ?? ""}
          maxLength={200}
          onChange={(title) => set({ title: title || null })}
        />
        <TextField
          label="Alt başlık"
          value={section.subtitle ?? ""}
          maxLength={500}
          onChange={(subtitle) => set({ subtitle: subtitle || null })}
        />
      </fieldset>

      {definition ? (
        <>
          <fieldset className="min-w-0 space-y-3">
            <legend className={legend}>İçerik</legend>
            <SectionFields
              fields={definition.content}
              values={section.config}
              onChange={(config) => set({ config })}
            />
          </fieldset>
          <fieldset className="min-w-0 space-y-3">
            <legend className={legend}>Tasarım</legend>
            <SectionFields
              fields={definition.design}
              values={section.config}
              onChange={(config) => set({ config })}
            />
          </fieldset>
        </>
      ) : (
        <p className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Bu panel “{sectionLabel(section.type)}” tipini tanımıyor. İçeriği
          korunur, ama buradan düzenlenemez.
        </p>
      )}

      <fieldset className="min-w-0 space-y-3">
        <legend className={legend}>Görünürlük</legend>
        <Toggle
          label="Aktif"
          checked={section.isActive}
          onChange={(isActive) => set({ isActive })}
        />
        <Toggle
          label="Masaüstünde göster"
          checked={section.showOnDesktop}
          onChange={(showOnDesktop) => set({ showOnDesktop })}
        />
        <Toggle
          label="Mobilde göster"
          checked={section.showOnMobile}
          onChange={(showOnMobile) => set({ showOnMobile })}
        />
        <TextField
          label="Yayın başlangıcı"
          type="datetime-local"
          value={toLocalInput(section.startsAt)}
          onChange={(value) => set({ startsAt: fromLocalInput(value) })}
        />
        <TextField
          label="Yayın bitişi"
          type="datetime-local"
          help="Boş bırakılan tarih sınır koymaz."
          value={toLocalInput(section.endsAt)}
          onChange={(value) => set({ endsAt: fromLocalInput(value) })}
        />
      </fieldset>
    </div>
  );
}
