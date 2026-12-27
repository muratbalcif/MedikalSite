import Link from "next/link";
import {
  columnStyle,
  SectionHeading,
} from "@/components/homepage/section-shell";
import { Carousel } from "@/components/ui/carousel";
import { Icon } from "@/components/ui/icon";
import { SafeImage } from "@/components/ui/safe-image";
import type { HomepageSection } from "@/types/homepage";

export function PromoBannerSection({
  section,
}: {
  section: HomepageSection<"PROMO_BANNER">;
}) {
  return (
    <>
      <SectionHeading section={section} />
      <Carousel
        label={section.title || "Kampanya kartları"}
        style={columnStyle(section.config, [6, 3, 2])}
      >
        {(section.data.items ?? []).map((item, index) => {
          const card = (
            <>
              <div className="relative flex aspect-[16/10] items-center justify-center bg-gradient-to-br from-primary-light to-accent-soft text-primary">
                {item.image ? (
                  <SafeImage
                    src={item.image}
                    alt=""
                    fill
                    sizes="(max-width:768px) 50vw, (max-width:1024px) 33vw, 25vw"
                    className="object-cover transition duration-300 group-hover:scale-105"
                  />
                ) : (
                  <Icon name={item.icon} className="h-11 w-11" />
                )}
              </div>
              <div className="flex-1 p-3">
                <p className="line-clamp-2 text-sm font-bold text-foreground group-hover:text-primary">
                  {item.title}
                </p>
                {item.description ? (
                  <p className="mt-1 line-clamp-2 text-xs text-text-secondary">
                    {item.description}
                  </p>
                ) : null}
              </div>
            </>
          );
          const frame =
            "group flex h-full flex-col overflow-hidden rounded-xl border border-border bg-white transition hover:border-primary hover:shadow-md";
          return (
            <li key={index}>
              {item.href ? (
                <Link href={item.href} className={frame}>
                  {card}
                </Link>
              ) : (
                <div className={frame}>{card}</div>
              )}
            </li>
          );
        })}
      </Carousel>
    </>
  );
}
