import clsx from "clsx";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import type { HomepageSection } from "@/types/homepage";

export function columnStyle(
  config: {
    columnsDesktop?: number;
    columnsTablet?: number;
    columnsMobile?: number;
  },
  fallback: [desktop: number, tablet: number, mobile: number] = [5, 3, 2],
): CSSProperties {
  return {
    "--cd": config.columnsDesktop ?? fallback[0],
    "--ct": config.columnsTablet ?? fallback[1],
    "--cm": config.columnsMobile ?? fallback[2],
  } as CSSProperties;
}

/** Visibility, background and heading shared by every section type. */
export function SectionShell({
  section,
  children,
}: {
  section: HomepageSection;
  children: ReactNode;
}) {
  const { background = "NONE" } = section.config;
  return (
    <section
      aria-label={section.title ? undefined : section.type.toLowerCase()}
      aria-labelledby={section.title ? `s-${section.id}` : undefined}
      className={clsx(
        !section.showOnMobile && "hidden md:block",
        !section.showOnDesktop && "md:hidden",
        background !== "NONE" && "rounded-2xl p-4 md:p-6",
        background === "SOFT" && "bg-surface-secondary",
        background === "TINT" &&
          "bg-gradient-to-r from-primary-light via-primary-soft to-accent-soft",
      )}
    >
      {children}
    </section>
  );
}

export function SectionHeading({
  section,
  href,
  action = "Tümünü Gör",
}: {
  section: HomepageSection;
  href?: string | null;
  action?: string;
}) {
  if (!section.title && !section.subtitle && !href) return null;
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div className="min-w-0">
        {section.title ? (
          <h2
            id={`s-${section.id}`}
            className="text-xl font-bold tracking-tight text-foreground after:mt-1.5 after:block after:h-0.5 after:w-12 after:rounded-full after:bg-accent md:text-2xl"
          >
            {section.title}
          </h2>
        ) : null}
        {section.subtitle ? (
          <p className="mt-1.5 text-sm text-text-secondary">
            {section.subtitle}
          </p>
        ) : null}
      </div>
      {href ? (
        <Link
          href={href}
          aria-label={section.title ? `${action}: ${section.title}` : action}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-white px-3.5 py-1.5 text-sm font-semibold text-primary transition hover:border-primary hover:bg-primary hover:text-white"
        >
          {action}
          <Icon name="chevron-right" className="h-4 w-4" />
        </Link>
      ) : null}
    </div>
  );
}
