"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { RequireAuth } from "@/components/auth/require-auth";
import { Header } from "@/components/layout/header";
import { Sidebar } from "@/components/layout/sidebar";
import { findNavItem } from "@/lib/nav";

const HIDDEN_KEY = "admin-nav-hidden";

export default function AdminShellLayout({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();
  const current = findNavItem(pathname);
  const [hidden, setHidden] = useState(false);
  const [drawer, setDrawer] = useState(false);

  useEffect(() => {
    try {
      setHidden(localStorage.getItem(HIDDEN_KEY) === "1");
    } catch {
      // Without storage the menu just starts visible.
    }
  }, []);
  useEffect(() => setDrawer(false), [pathname]);

  return (
    <RequireAuth>
      <div className="flex min-h-screen bg-slate-100">
        {hidden ? null : (
          <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 border-r border-slate-200 lg:block">
            <Sidebar />
          </aside>
        )}
        {drawer ? <Drawer onClose={() => setDrawer(false)} /> : null}
        <div className="flex min-w-0 flex-1 flex-col">
          <Header
            title={current?.label ?? "Admin"}
            menuHidden={hidden}
            onToggleMenu={() => {
              setHidden(!hidden);
              try {
                localStorage.setItem(HIDDEN_KEY, hidden ? "0" : "1");
              } catch {
                // Only not remembered.
              }
            }}
            onOpenDrawer={() => setDrawer(true)}
          />
          <main className="flex-1 p-4 sm:p-6">{children}</main>
        </div>
      </div>
    </RequireAuth>
  );
}

/** The menu on narrow screens; the dialog keeps focus and closes on Escape. */
function Drawer({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // A turned tablet shows the fixed menu, so the drawer must not stay.
    const wide = window.matchMedia("(min-width: 1024px)");
    const onWide = () => close.current();
    wide.addEventListener("change", onWide);
    return () => {
      wide.removeEventListener("change", onWide);
      dialog?.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Menü"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        // The backdrop, or a link, also one to the page that is open already.
        if (target === ref.current || target.closest("a")) onClose();
      }}
      className="m-0 h-dvh max-h-none w-72 max-w-[85vw] overflow-hidden p-0 backdrop:bg-black/50"
    >
      <div className="relative h-full">
        <Sidebar />
        <button
          type="button"
          aria-label="Menüyü kapat"
          onClick={onClose}
          className="absolute right-2 top-2 h-11 w-11 rounded-md text-2xl text-slate-200 hover:bg-white/10"
        >
          ×
        </button>
      </div>
    </dialog>
  );
}
