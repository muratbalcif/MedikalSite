/** Icon keys the storefront can draw (web/components/ui/icon.tsx). */
export const STOREFRONT_ICONS = [
  'stethoscope',
  'wheelchair',
  'bed',
  'bandage',
  'syringe',
  'ear',
  'lungs',
  'first-aid',
  'droplet',
  'hospital',
  'heart',
  'shield',
  'truck',
  'return',
  'check',
  'phone',
  'tag',
  'package',
] as const;

export type StorefrontIcon = (typeof STOREFRONT_ICONS)[number];
