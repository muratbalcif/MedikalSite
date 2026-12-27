"use client";

import clsx from "clsx";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Icon } from "@/components/ui/icon";

/**
 * Native scroll-snap rail: touch swiping comes from the browser, this only adds
 * buttons, page dots and optional autoplay. Children are <li> elements.
 */
export function Carousel({
  label,
  style,
  children,
  autoplaySeconds = 0,
}: {
  label: string;
  style?: CSSProperties;
  children: ReactNode;
  autoplaySeconds?: number;
}) {
  const rail = useRef<HTMLUListElement>(null);
  const [{ page, pages }, setPosition] = useState({ page: 0, pages: 1 });
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);

  const measure = useCallback(() => {
    const el = rail.current;
    if (!el || el.clientWidth === 0) return;
    const max = el.scrollWidth - el.clientWidth;
    // Sub-pixel column widths leave a pixel or two of phantom overflow.
    const count = max > 4 ? Math.ceil((el.scrollWidth - 4) / el.clientWidth) : 1;
    const current =
      max - el.scrollLeft < 4
        ? count - 1
        : Math.round(el.scrollLeft / el.clientWidth);
    setPosition((prev) =>
      prev.page === current && prev.pages === count
        ? prev
        : { page: current, pages: count },
    );
  }, []);

  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);

  const goTo = useCallback((target: number) => {
    const el = rail.current;
    if (el) el.scrollTo({ left: target * el.clientWidth });
  }, []);

  const autoplay = autoplaySeconds > 0 && pages > 1;
  useEffect(() => {
    if (!autoplay || paused || hovered) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setTimeout(
      () => goTo((page + 1) % pages),
      autoplaySeconds * 1000,
    );
    return () => clearTimeout(timer);
  }, [autoplay, autoplaySeconds, paused, hovered, page, pages, goTo]);

  const arrow =
    "absolute top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-white text-primary-dark shadow-md transition hover:bg-primary hover:text-white disabled:pointer-events-none disabled:opacity-0 md:flex";

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
    >
      <div className="relative">
        <ul ref={rail} className="cms-rail" style={style} onScroll={measure}>
          {children}
        </ul>
        {pages > 1 ? (
          <>
            <button
              type="button"
              aria-label="Önceki"
              disabled={page === 0 && !autoplay}
              onClick={() => goTo((page - 1 + pages) % pages)}
              className={clsx(arrow, "left-2 xl:-left-4")}
            >
              <Icon name="chevron-left" />
            </button>
            <button
              type="button"
              aria-label="Sonraki"
              disabled={page === pages - 1 && !autoplay}
              onClick={() => goTo((page + 1) % pages)}
              className={clsx(arrow, "right-2 xl:-right-4")}
            >
              <Icon name="chevron-right" />
            </button>
          </>
        ) : null}
      </div>
      {pages > 1 ? (
        <div className="mt-2 flex items-center justify-center">
          {Array.from({ length: pages }, (_, index) => (
            <button
              key={index}
              type="button"
              aria-label={`${index + 1}. sayfa`}
              aria-current={index === page}
              onClick={() => goTo(index)}
              className="flex h-6 min-w-6 items-center justify-center"
            >
              <span
                className={clsx(
                  "h-2 rounded-full transition-all",
                  index === page ? "w-5 bg-primary" : "w-2 bg-border",
                )}
              />
            </button>
          ))}
          {autoplay ? (
            <button
              type="button"
              aria-label={paused ? "Otomatik geçişi başlat" : "Otomatik geçişi durdur"}
              onClick={() => setPaused((value) => !value)}
              className="ml-1 flex h-6 w-6 items-center justify-center text-text-secondary"
            >
              <Icon name={paused ? "play" : "pause"} className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
