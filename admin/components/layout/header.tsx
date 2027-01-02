"use client";

import { useAuth } from "@/hooks/use-auth";

const MenuButton = ({
  label,
  className,
  onClick,
}: {
  label: string;
  className: string;
  onClick: () => void;
}) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    onClick={onClick}
    className={`h-11 w-11 shrink-0 items-center justify-center rounded-md border border-slate-300 text-slate-700 transition hover:bg-slate-50 ${className}`}
  >
    <svg
      aria-hidden
      viewBox="0 0 20 20"
      className="h-5 w-5 fill-none stroke-current stroke-2"
    >
      <path d="M3 5h14M3 10h14M3 15h14" />
    </svg>
  </button>
);

export function Header({
  title,
  menuHidden,
  onToggleMenu,
  onOpenDrawer,
}: {
  title: string;
  menuHidden: boolean;
  onToggleMenu: () => void;
  onOpenDrawer: () => void;
}) {
  const { user, logout } = useAuth();

  return (
    <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <MenuButton
          label="Menüyü aç"
          className="flex lg:hidden"
          onClick={onOpenDrawer}
        />
        <MenuButton
          label={menuHidden ? "Menüyü göster" : "Menüyü gizle"}
          className="hidden lg:flex"
          onClick={onToggleMenu}
        />
        <h2 className="truncate font-[family-name:var(--font-display)] text-xl font-semibold text-slate-900">
          {title}
        </h2>
      </div>
      <div className="flex shrink-0 items-center gap-4">
        <div className="hidden text-right text-sm sm:block">
          <p className="font-medium text-slate-800">
            {user?.firstName} {user?.lastName}
          </p>
          <p className="text-slate-500">{user?.email}</p>
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 transition hover:bg-slate-50"
        >
          Çıkış
        </button>
      </div>
    </header>
  );
}
