"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { Icon, type IconName } from "@/components/ui/icon";

export function HeaderAction({
  href,
  icon,
  label,
  exact,
}: {
  href: string;
  icon: IconName;
  label: string;
  exact?: boolean;
}) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname.startsWith(href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={clsx(
        "flex flex-col items-center gap-1 rounded-lg px-1.5 py-1.5 lg:px-2.5 text-xs font-semibold transition hover:bg-primary-soft hover:text-primary",
        active ? "text-primary" : "text-text-secondary",
      )}
    >
      <Icon name={icon} className="h-6 w-6" />
      {label}
    </Link>
  );
}
