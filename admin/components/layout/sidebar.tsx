"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment } from "react";
import clsx from "clsx";
import { usePermissions } from "@/hooks/use-permissions";
import { findNavItem, NAV_ITEMS } from "@/lib/nav";
import { isOnlyCashier } from "@/lib/permissions";

export function Sidebar() {
  const pathname = usePathname();
  const { can, roles } = usePermissions();
  const current = findNavItem(pathname);

  const items = NAV_ITEMS.filter((item) => {
    if (item.notForCashier && isOnlyCashier(roles)) return false;
    if (!item.permission) return true;
    return can(item.permission);
  });

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-slate-200 bg-[#16324f] text-slate-100">
      <div className="border-b border-white/10 px-5 py-6">
        <p className="text-xs uppercase tracking-[0.2em] text-[#d9e8ef]/80">
          ANAMUR ACİL MEDİKAL & ANAMUR İŞİTME MERKEZİ
        </p>
        <h1 className="mt-1 font-[family-name:var(--font-display)] text-xl font-semibold tracking-tight">
          Admin Panel
        </h1>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
        {items.map((item, index) => {
          const previous = items[index - 1]?.group;
          const active = item === current;
          return (
            <Fragment key={item.href}>
              {item.group && item.group !== previous ? (
                <p className="px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-[#d9e8ef]/70">
                  {item.group}
                </p>
              ) : null}
              {!item.group && previous ? (
                <hr className="!my-3 border-white/10" />
              ) : null}
              <Link
                href={item.href}
                className={clsx(
                  "block rounded-md px-3 py-2 text-sm transition-colors",
                  active
                    ? "bg-white/15 text-white"
                    : "text-slate-300 hover:bg-white/5 hover:text-white",
                )}
              >
                {item.label}
              </Link>
            </Fragment>
          );
        })}
      </nav>
    </aside>
  );
}
