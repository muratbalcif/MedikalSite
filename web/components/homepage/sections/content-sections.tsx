import clsx from "clsx";
import Link from "next/link";
import {
  columnStyle,
  SectionHeading,
} from "@/components/homepage/section-shell";
import { SafeProductHtml } from "@/components/product/safe-product-html";
import { Icon } from "@/components/ui/icon";
import { SafeImage } from "@/components/ui/safe-image";
import type { HomepageSection } from "@/types/homepage";

export function EditorialContentSection({
  section,
}: {
  section: HomepageSection<"EDITORIAL">;
}) {
  const { config } = section;
  return (
    <div
      className={clsx(
        "grid items-center gap-6",
        config.image && "md:grid-cols-[1.4fr_1fr]",
      )}
    >
      <div className={clsx(config.imagePosition === "LEFT" && "md:order-2")}>
        <SectionHeading section={section} />
        {config.html ? <SafeProductHtml html={config.html} /> : null}
        {config.buttonText && config.buttonUrl ? (
          <Link
            href={config.buttonUrl}
            className="mt-4 inline-flex min-h-11 items-center rounded-full bg-primary px-6 text-sm font-bold text-white transition hover:bg-primary-dark"
          >
            {config.buttonText}
          </Link>
        ) : null}
      </div>
      {config.image ? (
        <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-primary-soft">
          <SafeImage
            src={config.image}
            alt={config.imageAlt ?? ""}
            fill
            sizes="(max-width:768px) 100vw, 40vw"
            className="object-cover"
          />
        </div>
      ) : null}
    </div>
  );
}

export function TrustFeaturesSection({
  section,
}: {
  section: HomepageSection<"TRUST">;
}) {
  return (
    <>
      <SectionHeading section={section} />
      <ul className="cms-grid" style={columnStyle(section.config, [4, 2, 2])}>
        {(section.config.items ?? []).map((item, index) => (
          <li
            key={index}
            className="flex flex-col gap-3 rounded-xl border border-border bg-white p-4 sm:flex-row sm:items-center"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-light text-primary">
              <Icon name={item.icon} className="h-6 w-6" />
            </span>
            <span>
              <span className="block text-sm font-bold text-foreground">
                {item.title}
              </span>
              <span className="mt-0.5 block text-xs leading-5 text-text-secondary">
                {item.description}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
