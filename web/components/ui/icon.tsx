/** Line icons on a 24px grid. CMS keys must match STOREFRONT_ICONS in the API. */
const PATHS = {
  stethoscope: "M6 3H4v6a5 5 0 0 0 10 0V3h-2M9 14v2a5 5 0 0 0 10 0v-3M19 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
  wheelchair: "M9 5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3M9 7v7h6l3 6h2M9 10h5M7 11.5A5.5 5.5 0 1 0 14.5 18",
  bed: "M3 5v14M3 16h18v3M21 16v-3a3 3 0 0 0-3-3h-7v6M7 13a1.75 1.75 0 1 0 0-3.5A1.75 1.75 0 0 0 7 13",
  bandage: "m10 20 10-10a4.2 4.2 0 0 0-6-6L4 14a4.2 4.2 0 0 0 6 6M8.5 9.5l6 6M12 10v.01M10 12v.01M14 12v.01M12 14v.01",
  syringe: "m17 3 4 4M19 5l-3.5 3.5M12 5l7 7M14 7l-9 9v3h3l9-9M5 19l-3 3M9 12l2 2",
  ear: "M7 9a5 5 0 1 1 10 0c0 3-3 4-3 7a3.5 3.5 0 0 1-6.5 2M10 10a2 2 0 1 1 3.5 1.3c-.8.8-1.5 1.2-1.5 2.7",
  lungs: "M12 3v9M12 9l-3 3M12 9l3 3M8 7c-3 1-5 6-5 11 0 2 1 3 3 2.5l2-.5c1-.3 1-1 1-2V8c0-1-.5-1-1-1M16 7c3 1 5 6 5 11 0 2-1 3-3 2.5l-2-.5c-1-.3-1-1-1-2V8c0-1 .5-1 1-1",
  "first-aid": "M4 8h16v12H4zM9 8V5h6v3M12 11v6M9 14h6",
  droplet: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11M9.5 15a2.5 2.5 0 0 0 2.5 2.5",
  hospital: "M5 21V6h14v15M3 21h18M12 8.5v4M10 10.5h4M10 21v-4h4v4M8 15v.01M16 15v.01",
  heart: "M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10",
  shield: "M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM9 12l2 2 4-4",
  truck: "M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
  return: "M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10H8",
  check: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M8.5 12l2.5 2.5 4.5-5",
  phone: "M5 4h4l1.5 5-2.5 1.5a11 11 0 0 0 5.5 5.5L15 13.5l5 1.5v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1",
  tag: "M3 12V4h8l10 10-8 8zM7.5 8.5v.01",
  package: "m12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9",
  // Interface icons (not selectable in the CMS)
  cart: "M3 4h2l2.5 11h10L20 7H6M9 21a1.2 1.2 0 1 0 0-2.4A1.2 1.2 0 0 0 9 21M17 21a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 20c1-4 4-5.5 8-5.5s7 1.5 8 5.5",
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "m6 6 12 12M18 6 6 18",
  "chevron-down": "m6 9 6 6 6-6",
  "chevron-left": "m15 6-6 6 6 6",
  "chevron-right": "m9 6 6 6-6 6",
  pause: "M9 6v12M15 6v12",
  play: "M8 5v14l11-7z",
  mail: "M3 6h18v12H3zM3 7l9 6 9-6",
  pin: "M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11M12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
  chat: "M4 20l1.5-4A8 8 0 1 1 9 19zM9 10.5h6M9 13.5h4",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  className = "h-5 w-5",
}: {
  name: string | null | undefined;
  className?: string;
}) {
  const path =
    name && Object.hasOwn(PATHS, name)
      ? PATHS[name as IconName]
      : PATHS["first-aid"];
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={path} />
    </svg>
  );
}
