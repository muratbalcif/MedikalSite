import { apiRequest } from "@/lib/api-client";
import type { PaginatedResponse } from "@/types/api";

export type ExternalStatus = "PENDING" | "IMPORTED" | "DUPLICATE" | "FAILED";

export type ExternalProduct = {
  id: string;
  source: string;
  sourceUrl: string | null;
  name: string;
  brand: string | null;
  category: string | null;
  sku: string | null;
  referencePrice: string | null;
  importStatus: ExternalStatus;
  statusReason: string | null;
  approvedAt: string | null;
  importedProduct: {
    id: string;
    name: string;
    sku: string;
    active: boolean;
    brand: { name: string; active: boolean };
    category: { name: string; active: boolean };
  } | null;
};

export type ExternalReport = {
  mainCategories: number;
  subCategories: number;
  brands: number;
  products: number;
  pending: number;
  imported: number;
  duplicates: number;
  failed: number;
};

export type ExternalFilter = Partial<
  Record<"q" | "brand" | "category" | "source", string>
>;

export type ExternalImportResult = {
  imported: number;
  duplicates: number;
  failed: number;
  remaining: number;
};

const BASE = "/admin/external-products";

const post = <T>(path: string, body: unknown) =>
  apiRequest<T>(`${BASE}${path}`, {
    method: "POST",
    body,
  });

/** Empty filter boxes mean "no filter". */
const filled = (filter: Record<string, string | undefined>) =>
  Object.fromEntries(
    Object.entries(filter).filter((entry): entry is [string, string] =>
      Boolean(entry[1]),
    ),
  );

export const externalProductsService = {
  list(page: number, filter: ExternalFilter & { status?: string }) {
    const query = new URLSearchParams({
      page: String(page),
      limit: "50",
      ...filled(filter),
    });
    return apiRequest<PaginatedResponse<ExternalProduct>>(`${BASE}?${query}`);
  },
  report(source?: string) {
    const query = new URLSearchParams(filled({ source }));
    return apiRequest<ExternalReport>(`${BASE}/report?${query}`);
  },
  upload(file: File, source: string) {
    const form = new FormData();
    form.append("source", source);
    form.append("file", file);
    return apiRequest<{
      added: number;
      alreadyKnown: number;
      rejected: number;
      errors: { row: number; message: string }[];
    }>(`${BASE}/upload`, { method: "POST", body: form });
  },
  importIds: (ids: string[]) => post<ExternalImportResult>("/import", { ids }),
  importNext: (filter: ExternalFilter) =>
    post<ExternalImportResult>("/import", { filter: filled(filter) }),
  update: (
    id: string,
    body: Partial<Record<"name" | "brand" | "category" | "sku", string>>,
  ) =>
    apiRequest<ExternalProduct>(`${BASE}/${id}`, {
      method: "PATCH",
      body,
    }),
  approve: (
    id: string,
    body: { price: string; stock: number; publishCatalog: boolean },
  ) => post<ExternalProduct>(`/${id}/approve`, body),
};
