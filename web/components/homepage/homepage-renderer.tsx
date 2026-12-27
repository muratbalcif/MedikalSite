import { Suspense } from "react";
import { SectionBoundary } from "@/components/homepage/section-boundary";
import { getSectionDefinition } from "@/components/homepage/section-registry";
import { SectionShell } from "@/components/homepage/section-shell";
import type { Homepage, HomepageSection } from "@/types/homepage";

function PreviewNote({ section }: { section: HomepageSection }) {
  return (
    <p className="rounded-xl border border-dashed border-border bg-surface-secondary px-4 py-6 text-center text-sm text-text-secondary">
      “{section.title || section.type}” bölümünde gösterilecek içerik yok.
      Ziyaretçiler bu bölümü görmez.
    </p>
  );
}

/** Order, activity and dates are already applied by the API. */
export function HomepageRenderer({
  homepage,
  preview = false,
}: {
  homepage: Homepage;
  preview?: boolean;
}) {
  return (
    <div className="space-y-8 pb-6 md:space-y-12">
      <h1 className="sr-only">{homepage.seo.title || "Anamur Medikal"}</h1>
      {homepage.sections.map((section) => {
        const definition = getSectionDefinition(section.type);
        if (!definition || definition.isEmpty(section)) {
          return preview ? (
            <PreviewNote key={section.id} section={section} />
          ) : null;
        }
        const { Component } = definition;
        return (
          <SectionBoundary key={section.id}>
            {/* Suspense keeps a server render error inside this section. */}
            <Suspense>
              <SectionShell section={section}>
                <Component section={section} />
              </SectionShell>
            </Suspense>
          </SectionBoundary>
        );
      })}
    </div>
  );
}
