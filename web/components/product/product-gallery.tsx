"use client";

import { useRef, useState } from "react";
import { SafeImage } from "@/components/ui/safe-image";
import { primaryFirst, resolveProductImageSrc } from "@/lib/product-image";
import type { ProductImage } from "@/types/api";

const arrowClass =
  "absolute top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-white/90 text-2xl text-navy shadow-sm hover:bg-white";

/** Product photos: arrows, thumbnails, and swiping through native scrolling. */
export function ProductGallery({
  images: given,
  name,
}: {
  images: ProductImage[];
  name: string;
}) {
  const images = primaryFirst(given);
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const many = images.length > 1;

  function show(next: number) {
    const target = (next + images.length) % images.length;
    const element = track.current;
    element?.scrollTo({ left: target * element.clientWidth });
  }

  return (
    <div role="group" aria-label="Ürün görselleri">
      <div className="relative aspect-square overflow-hidden rounded-lg border bg-white">
        <div
          ref={track}
          tabIndex={many ? 0 : undefined}
          aria-label={many ? "Görseller, ok tuşlarıyla gezilir" : undefined}
          role={many ? "region" : undefined}
          className="flex h-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] motion-safe:scroll-smooth [&::-webkit-scrollbar]:hidden"
          onScroll={(e) =>
            setIndex(
              Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth),
            )
          }
          onKeyDown={(e) => {
            const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
            if (!step || !many) return;
            e.preventDefault();
            show(index + step);
          }}
        >
          {images.map((image, i) => (
            <div key={image.id} className="relative h-full w-full shrink-0 snap-center">
              <SafeImage
                src={resolveProductImageSrc(image.url)}
                alt={image.alt ?? name}
                fill
                priority={i === 0}
                className="object-contain p-6"
                sizes="(max-width:1024px) 100vw, 50vw"
              />
            </div>
          ))}
        </div>
        {many ? (
          <>
            <button
              type="button"
              aria-label="Önceki görsel"
              className={`${arrowClass} left-3`}
              onClick={() => show(index - 1)}
            >
              ‹
            </button>
            <button
              type="button"
              aria-label="Sonraki görsel"
              className={`${arrowClass} right-3`}
              onClick={() => show(index + 1)}
            >
              ›
            </button>
            <span
              aria-live="polite"
              className="absolute bottom-3 right-3 rounded-full bg-navy/80 px-2.5 py-0.5 text-xs font-medium text-white"
            >
              {index + 1} / {images.length}
            </span>
          </>
        ) : null}
      </div>
      {many ? (
        <div className="mt-3 grid grid-cols-5 gap-2">
          {images.map((image, i) => (
            <button
              key={image.id}
              type="button"
              aria-label={`${i + 1}. görseli göster`}
              aria-current={i === index}
              className={`relative aspect-square overflow-hidden rounded border bg-white ${
                i === index ? "border-primary ring-2 ring-primary" : "hover:border-primary"
              }`}
              onClick={() => show(i)}
            >
              <SafeImage
                src={resolveProductImageSrc(image.url)}
                alt=""
                fill
                className="object-contain p-1"
                sizes="120px"
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
