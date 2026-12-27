import { getImageProps } from "next/image";
import Link from "next/link";
import { Carousel } from "@/components/ui/carousel";
import { isOptimizableImage } from "@/lib/product-image";
import type { HomepageBanner, HomepageSection } from "@/types/homepage";

/** Art-directed: the browser downloads only the image for its breakpoint. */
function HeroPicture({
  desktop,
  mobile,
  alt,
  priority,
}: {
  desktop: string;
  mobile: string;
  alt: string;
  priority: boolean;
}) {
  const image = (src: string, width: number, height: number) =>
    getImageProps({
      src,
      alt,
      width,
      height,
      sizes: "(max-width: 1280px) 100vw, 1280px",
      unoptimized: !isOptimizableImage(src),
      loading: priority ? "eager" : "lazy",
      fetchPriority: priority ? "high" : "auto",
    }).props;
  const wide = image(desktop, 1600, 600);
  const narrow = image(mobile, 800, 800);
  return (
    <picture>
      <source
        media="(min-width: 768px)"
        srcSet={wide.srcSet ?? wide.src}
        sizes={wide.sizes}
      />
      {/* eslint-disable-next-line jsx-a11y/alt-text -- props (incl. alt) come from getImageProps */}
      <img
        {...narrow}
        className="absolute inset-0 h-full w-full object-cover"
      />
    </picture>
  );
}

export function HeroBannerSection({
  section,
}: {
  section: HomepageSection<"HERO_BANNER">;
}) {
  const { config, data } = section;
  const showText = config.showText ?? true;
  const banners = data.banners ?? [];
  // Without banner records the section's own title, image and button are the slide.
  const slides: (Omit<HomepageBanner, "imageUrl"> & {
    imageUrl: string | null;
  })[] = banners.length
    ? banners
    : [
        {
          id: section.id,
          title: section.title ?? "",
          subtitle: section.subtitle,
          imageUrl: config.desktopImage || null,
          mobileImageUrl: config.mobileImage || null,
          imageAlt: config.imageAlt || null,
          buttonText: config.buttonText || null,
          href: config.buttonUrl || null,
        },
      ];

  return (
    <Carousel
      label={section.title || "Öne çıkan kampanyalar"}
      style={
        {
          "--cm": 1,
          "--ct": 1,
          "--cd": 1,
          "--gap": "0px",
        } as React.CSSProperties
      }
      autoplaySeconds={config.autoplaySeconds}
    >
      {slides.map((slide, index) => {
        const withText = showText || !slide.imageUrl;
        const content = (
          <>
            {slide.imageUrl ? (
              <HeroPicture
                desktop={slide.imageUrl}
                mobile={slide.mobileImageUrl || slide.imageUrl}
                alt={slide.imageAlt || (withText ? "" : slide.title)}
                priority={index === 0}
              />
            ) : (
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_82%_30%,rgba(74,169,190,0.45),transparent_38%),linear-gradient(115deg,#16324f_0%,#1b6b8f_60%,#2a7f8f_100%)]" />
            )}
            {withText ? (
              <>
                {slide.imageUrl ? (
                  <div className="absolute inset-0 bg-gradient-to-t from-primary-dark/85 via-primary-dark/35 to-transparent md:bg-gradient-to-r md:from-primary-dark/85 md:via-primary-dark/45" />
                ) : null}
                <div className="relative flex h-full max-w-xl flex-col items-start justify-end gap-3 p-6 text-white md:justify-center md:p-14">
                  <h2 className="text-2xl font-bold leading-tight md:text-4xl lg:text-5xl">
                    {slide.title}
                  </h2>
                  {slide.subtitle ? (
                    <p className="text-sm leading-6 text-white/90 md:text-lg md:leading-7">
                      {slide.subtitle}
                    </p>
                  ) : null}
                  {slide.href && slide.buttonText ? (
                    <span className="mt-2 inline-flex min-h-11 items-center rounded-full bg-white px-6 text-sm font-bold text-primary-dark transition group-hover:bg-primary-light">
                      {slide.buttonText}
                    </span>
                  ) : null}
                </div>
              </>
            ) : null}
          </>
        );
        const frame =
          "group relative block aspect-square overflow-hidden rounded-2xl sm:aspect-[16/10] md:aspect-[16/6]";
        return (
          <li key={slide.id}>
            {slide.href ? (
              <Link href={slide.href} className={frame}>
                {content}
              </Link>
            ) : (
              <div className={frame}>{content}</div>
            )}
          </li>
        );
      })}
    </Carousel>
  );
}
