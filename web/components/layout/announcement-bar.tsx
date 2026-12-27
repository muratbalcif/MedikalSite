import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import type { StorefrontSettings } from "@/types/homepage";

export function AnnouncementBar({
  settings,
}: {
  settings: StorefrontSettings;
}) {
  const { isActive, items } = settings.announcement;
  if (!isActive || items.length === 0) return null;
  return (
    <aside
      aria-label="Duyurular"
      className="bg-primary-dark text-xs font-medium text-white md:text-sm"
    >
      <ul className="mx-auto flex max-w-7xl items-center gap-6 overflow-x-auto whitespace-nowrap px-4 py-2 [scrollbar-width:none] md:justify-center md:gap-10">
        {items.map((item, index) => {
          const content = (
            <>
              {item.icon ? <Icon name={item.icon} className="h-4 w-4" /> : null}
              {item.text}
            </>
          );
          return (
            <li key={index}>
              {item.url ? (
                <Link
                  href={item.url}
                  className="inline-flex items-center gap-1.5 hover:underline"
                >
                  {content}
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  {content}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
