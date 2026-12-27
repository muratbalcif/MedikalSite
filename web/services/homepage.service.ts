import { cache } from "react";
import { apiFetch } from "@/lib/api/base";
import { serverApiFetch } from "@/lib/api/server";
import type { Homepage, StorefrontSettings } from "@/types/homepage";

/** cache(): generateMetadata and the page share one request per render. */
export const getHomepage = cache(() => serverApiFetch<Homepage>("/homepage"));

export const getStorefrontSettings = cache(() =>
  apiFetch<StorefrontSettings>("/homepage/settings"),
);

export const getHomepagePreview = (token: string) =>
  apiFetch<Homepage>("/homepage/preview", {
    headers: { "x-preview-token": token },
  });
