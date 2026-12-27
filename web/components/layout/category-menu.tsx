"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { SafeImage } from "@/components/ui/safe-image";
import type { CategoryNode } from "@/types/api";

/** Desktop category bar. One shared panel shows the hovered or focused root. */
export function CategoryMenu({ categories }: { categories: CategoryNode[] }) {
  const pathname = usePathname();
  const [activeId, setActiveId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const button = useRef<HTMLButtonElement>(null);
  const active = categories.find((category) => category.id === activeId);

  useEffect(() => setActiveId(null), [pathname]);
  useEffect(() => () => clearTimeout(timer.current), []);

  // A short delay keeps the panel from flashing while the pointer passes by.
  const later = (id: string | null) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setActiveId(id), 120);
  };
  const now = (id: string | null) => {
    clearTimeout(timer.current);
    setActiveId(id);
  };

  const item =
    "inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition hover:border-accent hover:text-primary";

  return (
    <nav
      aria-label="Kategoriler"
      className="relative hidden border-t border-border md:block"
      onMouseLeave={() => later(null)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && activeId) {
          now(null);
          button.current?.focus();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) now(null);
      }}
    >
      <div className="mx-auto flex max-w-7xl items-center overflow-x-auto px-4 [scrollbar-width:none]">
        {categories.length ? (
          <button
            ref={button}
            type="button"
            aria-expanded={Boolean(active)}
            aria-controls="category-panel"
            onClick={() => now(active ? null : categories[0].id)}
            className={clsx(item, "border-transparent pl-0 text-primary-dark")}
          >
            <Icon name="menu" />
            Tüm Kategoriler
          </button>
        ) : (
          <Link
            href="/categories"
            className={clsx(item, "border-transparent pl-0")}
          >
            Tüm Kategoriler
          </Link>
        )}
        <Link
          href="/campaigns"
          onMouseEnter={() => later(null)}
          className={clsx(item, "border-transparent text-error")}
        >
          Kampanyalar
        </Link>
        {categories.map((category) => (
          <Link
            key={category.id}
            href={`/categories/${category.slug}`}
            onMouseEnter={() => later(category.id)}
            className={clsx(
              item,
              activeId === category.id ||
                pathname === `/categories/${category.slug}`
                ? "border-accent text-primary"
                : "border-transparent text-foreground",
            )}
          >
            {category.name}
          </Link>
        ))}
      </div>

      <div
        id="category-panel"
        hidden={!active}
        onMouseEnter={() => clearTimeout(timer.current)}
        className="absolute inset-x-0 top-full z-50 border-t border-border bg-white shadow-xl"
      >
        {active ? (
          <div className="mx-auto grid max-w-7xl grid-cols-[240px_1fr] gap-6 px-4 py-5 lg:grid-cols-[260px_1fr_220px]">
            <ul className="max-h-[60vh] overflow-y-auto border-r border-border pr-3">
              {categories.map((category) => (
                <li key={category.id}>
                  <Link
                    href={`/categories/${category.slug}`}
                    onMouseEnter={() => later(category.id)}
                    onFocus={() => now(category.id)}
                    className={clsx(
                      "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium",
                      category.id === active.id
                        ? "bg-primary-light text-primary-dark"
                        : "text-foreground hover:bg-primary-soft",
                    )}
                  >
                    <Icon
                      name={category.icon}
                      className="h-5 w-5 shrink-0 text-primary"
                    />
                    <span className="flex-1">{category.name}</span>
                    <Icon
                      name="chevron-right"
                      className="h-4 w-4 shrink-0 text-muted"
                    />
                  </Link>
                </li>
              ))}
            </ul>
            <div className="max-h-[60vh] overflow-y-auto">
              <ul className="grid grid-cols-2 gap-x-6 gap-y-4 xl:grid-cols-3">
                {(active.children ?? []).map((child) => (
                  <li key={child.id}>
                    <Link
                      href={`/categories/${child.slug}`}
                      className="text-sm font-bold text-primary-dark hover:text-primary"
                    >
                      {child.name}
                    </Link>
                    {child.children?.length ? (
                      <ul className="mt-1.5 space-y-1">
                        {child.children.map((leaf) => (
                          <li key={leaf.id}>
                            <Link
                              href={`/categories/${leaf.slug}`}
                              className="text-sm text-text-secondary hover:text-primary"
                            >
                              {leaf.name}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>
              <Link
                href={`/categories/${active.slug}`}
                className="mt-5 inline-flex items-center gap-1 text-sm font-bold text-primary hover:underline"
              >
                {active.name}: tüm ürünleri gör
                <Icon name="chevron-right" className="h-4 w-4" />
              </Link>
            </div>
            <div className="relative hidden aspect-square items-center justify-center self-start overflow-hidden rounded-xl bg-primary-soft text-primary lg:flex">
              {active.image ? (
                <SafeImage
                  src={active.image}
                  alt=""
                  fill
                  sizes="220px"
                  className="object-cover"
                />
              ) : (
                <Icon name={active.icon} className="h-20 w-20" />
              )}
            </div>
          </div>
        ) : null}
      </div>
    </nav>
  );
}
