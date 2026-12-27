"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { NavLink } from "@/components/layout/nav-link";
import { Icon } from "@/components/ui/icon";
import type { CategoryNode } from "@/types/api";

/** <dialog> gives focus trapping, Escape and the backdrop natively. */
export function MobileNav({ categories }: { categories: CategoryNode[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const close = () => dialog.current?.close();

  useEffect(close, [pathname]);

  return (
    <>
      <button
        type="button"
        aria-label="Menü"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className="flex h-11 w-11 items-center justify-center rounded-lg text-primary-dark hover:bg-primary-soft"
      >
        <Icon name="menu" className="h-7 w-7" />
      </button>
      <dialog
        ref={dialog}
        aria-label="Menü"
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
        className="m-0 h-dvh max-h-none w-[min(22rem,90vw)] max-w-none bg-white text-foreground backdrop:bg-black/50 open:flex open:flex-col"
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-lg font-bold text-primary-dark">Menü</p>
          <button
            type="button"
            aria-label="Menüyü kapat"
            onClick={close}
            className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-primary-soft"
          >
            <Icon name="close" />
          </button>
        </div>
        <nav
          aria-label="Mobil menü"
          onClick={(event) => {
            // Also closes when the tapped link is the current page.
            if ((event.target as HTMLElement).closest("a")) close();
          }}
          className="flex-1 overflow-y-auto pb-6"
        >
          <div className="grid gap-1 border-b border-border p-3">
            <NavLink href="/account" exact>
              Hesabım
            </NavLink>
            <NavLink href="/account/orders">Siparişlerim</NavLink>
            <NavLink href="/account/favorites">Favorilerim</NavLink>
            <NavLink href="/products">Tüm Ürünler</NavLink>
            <NavLink href="/campaigns">Kampanyalar</NavLink>
            <NavLink href="/brands">Markalar</NavLink>
          </div>
          <p className="px-4 pb-1 pt-4 text-xs font-bold uppercase tracking-wide text-muted">
            Kategoriler
          </p>
          {categories.map((category) => (
            <details key={category.id} className="group border-b border-border">
              <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                <Icon name={category.icon} className="h-5 w-5 text-primary" />
                <span className="flex-1">{category.name}</span>
                <Icon
                  name="chevron-down"
                  className="h-4 w-4 transition group-open:rotate-180"
                />
              </summary>
              <ul className="bg-surface-secondary py-1">
                <li>
                  <Link
                    href={`/categories/${category.slug}`}
                    className="flex min-h-11 items-center pl-12 pr-4 text-sm font-bold text-primary"
                  >
                    Tüm ürünleri gör
                  </Link>
                </li>
                {(category.children ?? []).map((child) => (
                  <li key={child.id}>
                    <Link
                      href={`/categories/${child.slug}`}
                      className="flex min-h-11 items-center pl-12 pr-4 text-sm"
                    >
                      {child.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </nav>
      </dialog>
    </>
  );
}
