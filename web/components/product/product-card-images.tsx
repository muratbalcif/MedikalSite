"use client";

import { useState, type PointerEvent } from "react";
import { SafeImage } from "@/components/ui/safe-image";
import { primaryFirst, resolveProductImageSrc } from "@/lib/product-image";
import type { ProductImage } from "@/types/api";

/** The mouse position picks the photo. Others load on the first hover only. */
export function ProductCardImages({
  images: given,
  name,
}: {
  images: ProductImage[];
  name: string;
}) {
  const images = primaryFirst(given);
  const [hovered, setHovered] = useState(false);
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  const many = images.length > 1;
  // The first photo stays until the chosen one is there.
  const shown = loaded[images[index]?.id] ? index : 0;

  function pick(e: PointerEvent<HTMLDivElement>) {
    if (!many || e.pointerType !== "mouse") return;
    const box = e.currentTarget.getBoundingClientRect();
    const at = Math.floor(((e.clientX - box.left) / box.width) * images.length);
    setHovered(true);
    setIndex(Math.min(images.length - 1, Math.max(0, at)));
  }

  return (
    <div
      className="absolute inset-0"
      onPointerMove={pick}
      onPointerLeave={() => setIndex(0)}
    >
      {(hovered ? images : images.slice(0, 1)).map((image, i) => (
        <SafeImage
          key={image.id}
          src={resolveProductImageSrc(image.url)}
          alt={i === 0 ? (image.alt ?? name) : ""}
          fill
          sizes="(max-width:768px) 50vw, (max-width:1024px) 33vw, 20vw"
          className={`object-contain p-5 transition-transform duration-300 group-hover:scale-[1.03] ${
            i === shown ? "" : "opacity-0"
          }`}
          onLoad={() => setLoaded((old) => ({ ...old, [image.id]: true }))}
        />
      ))}
      {many ? (
        <span
          aria-hidden
          className="absolute inset-x-5 bottom-2 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100"
        >
          {images.map((image, i) => (
            <span
              key={image.id}
              className={`h-1 flex-1 rounded-full ${i === index ? "bg-primary" : "bg-border"}`}
            />
          ))}
        </span>
      ) : null}
    </div>
  );
}
