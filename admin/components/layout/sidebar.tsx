"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import clsx from "clsx";
import { usePermissions } from "@/hooks/use-permissions";
import { findNavItem, visibleGroups, type NavItem } from "@/lib/nav";
import { isOnlyCashier } from "@/lib/permissions";

const OPEN_KEY = "admin-nav-open";

/** A broken or blocked storage only means that nothing is remembered. */
function readOpen(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.map(String) : [];
  } catch {
    return [];
  }
}

/** Rendered behind the login check, so always in the browser. */
export function Sidebar() {
  const pathname = usePathname();
  const { can, roles } = usePermissions();
  const id = useId();
  const active = useRef<HTMLAnchorElement>(null);
  const [open, setOpen] = useState(readOpen);

  const current = findNavItem(pathname);
  const groups = visibleGroups(can, isOnlyCashier(roles));
  const currentGroup = groups.find((group) =>
    group.items.some((item) => item === current),
  )?.title;
  const closable = groups.filter((group) => group.items.length > 1);
  const allOpen = closable.every((group) => open.includes(group.title));

  const change = (next: string[]) => {
    setOpen(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(next));
    } catch {
      // See readOpen.
    }
  };

  // Going to a page opens its group; the user may close it again.
  useEffect(() => {
    if (currentGroup) {
      setOpen((old) =>
        old.includes(currentGroup) ? old : [...old, currentGroup],
      );
    }
  }, [currentGroup, pathname]);
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest" });
  }, [pathname]);

  const link = (item: NavItem) => (
    <Link
      href={item.href}
      ref={item === current ? active : undefined}
      aria-current={item === current ? "page" : undefined}
      className={clsx(
        "flex min-h-11 items-center rounded-md px-3 py-2 text-sm transition-colors lg:min-h-9",
        item === current
          ? "bg-white/15 font-medium text-white"
          : "text-slate-300 hover:bg-white/5 hover:text-white",
      )}
    >
      {item.label}
    </Link>
  );

  return (
    <div className="flex h-full flex-col bg-[#16324f] text-slate-100">
      <div className="border-b border-white/10 px-5 py-5">
        <p className="text-xs uppercase tracking-[0.2em] text-[#d9e8ef]/80">
          ANAMUR ACİL MEDİKAL & ANAMUR İŞİTME MERKEZİ
        </p>
        <h1 className="mt-1 font-[family-name:var(--font-display)] text-xl font-semibold tracking-tight">
          Admin Panel
        </h1>
      </div>
      <nav
        aria-label="Ana menü"
        className="flex-1 space-y-1 overflow-y-auto px-3 py-3"
      >
        {closable.length > 1 ? (
          <button
            type="button"
            className="block w-full rounded-md px-3 py-1.5 text-right text-xs text-[#d9e8ef]/80 hover:bg-white/5 hover:text-white"
            onClick={() =>
              change(allOpen ? [] : closable.map((group) => group.title))
            }
          >
            {allOpen ? "Tümünü kapat" : "Tümünü aç"}
          </button>
        ) : null}
        {groups.map((group, index) => {
          // A heading over one link would only be one more click.
          if (group.items.length === 1) {
            return <Fragment key={group.title}>{link(group.items[0]!)}</Fragment>;
          }
          const expanded = open.includes(group.title);
          const listId = `${id}-${index}`;
          return (
            <div key={group.title}>
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={listId}
                className={clsx(
                  "flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm font-semibold hover:bg-white/5 hover:text-white",
                  group.title === currentGroup ? "text-white" : "text-[#d9e8ef]",
                )}
                onClick={() =>
                  change(
                    expanded
                      ? open.filter((title) => title !== group.title)
                      : [...open, group.title],
                  )
                }
              >
                {group.title}
                <svg
                  aria-hidden
                  viewBox="0 0 20 20"
                  className={clsx(
                    "h-4 w-4 shrink-0 fill-none stroke-current stroke-2 transition-transform motion-reduce:transition-none",
                    expanded && "rotate-90",
                  )}
                >
                  <path d="m7 4 6 6-6 6" />
                </svg>
              </button>
              <ul
                id={listId}
                hidden={!expanded}
                className="mb-2 ml-3 space-y-0.5 border-l border-white/15 pl-2"
              >
                {group.items.map((item, i) => (
                  <li key={item.href}>
                    {item.section && item.section !== group.items[i - 1]?.section ? (
                      <p className="px-3 pb-1 pt-2 text-xs text-[#d9e8ef]/70">
                        {item.section}
                      </p>
                    ) : null}
                    {link(item)}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
    </div>
  );
}
