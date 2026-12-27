import Image from "next/image";
import Link from "next/link";
import { CartNavLink } from "@/components/layout/cart-nav-link";
import { CategoryMenu } from "@/components/layout/category-menu";
import { HeaderAction } from "@/components/layout/header-action";
import { HeaderSearch } from "@/components/layout/header-search";
import { MobileNav } from "@/components/layout/mobile-nav";
import type { CategoryNode } from "@/types/api";

export function SiteHeader({ categories }: { categories: CategoryNode[] }) {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 md:flex-nowrap md:gap-4 lg:gap-6">
        <div className="md:hidden">
          <MobileNav categories={categories} />
        </div>
        <Link
          href="/"
          className="shrink-0"
          aria-label="ANAMUR ACİL MEDİKAL & ANAMUR İŞİTME MERKEZİ ana sayfa"
        >
          <Image
            src="/brand-wordmark.png"
            alt=""
            width={1429}
            height={594}
            priority
            sizes="180px"
            className="h-11 w-auto object-contain md:h-16"
          />
        </Link>
        <div className="order-last w-full md:order-none md:min-w-0 md:flex-1">
          <HeaderSearch categories={categories} />
        </div>
        <nav
          aria-label="Hesap ve sepet"
          className="ml-auto flex items-center md:ml-0"
        >
          <div className="hidden items-center md:flex">
            <HeaderAction href="/account" icon="user" label="Hesabım" exact />
            <HeaderAction
              href="/account/orders"
              icon="package"
              label="Siparişlerim"
            />
            <HeaderAction
              href="/account/favorites"
              icon="heart"
              label="Favorilerim"
            />
          </div>
          <CartNavLink />
        </nav>
      </div>
      <CategoryMenu categories={categories} />
    </header>
  );
}
