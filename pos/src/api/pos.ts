import { posRequest } from "./http";
import { usePosStore } from "../store/pos-store";
import type {
  CreatePosReturnRequest,
  CreatePosSaleRequest,
  Paginated,
  PosCatalogPage,
  PosProductLookup,
  PosRegister,
  PosReturn,
  PosSale,
  PosSaleListItem,
} from "../types/api";

/** Stock numbers are those of the warehouse this register sells from. */
function withWarehouse(params: URLSearchParams): URLSearchParams {
  const { warehouseId } = usePosStore.getState();
  if (warehouseId) params.set("warehouseId", warehouseId);
  return params;
}

export function listRegisters(): Promise<PosRegister[]> {
  return posRequest<PosRegister[]>("/pos/registers");
}

export function lookupProducts(
  q: string,
  customerId?: string | null,
  categoryId?: string,
): Promise<PosProductLookup[]> {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (customerId) params.set("customerId", customerId);
  if (categoryId) params.set("categoryId", categoryId);
  return posRequest<PosProductLookup[]>(`/pos/products/lookup?${withWarehouse(params)}`);
}

/** Current price and stock; products that can no longer be sold are missing. */
export async function getProducts(
  ids: string[],
  customerId?: string | null,
): Promise<PosProductLookup[]> {
  const pages: Promise<PosProductLookup[]>[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const params = new URLSearchParams({ ids: ids.slice(i, i + 100).join(",") });
    if (customerId) params.set("customerId", customerId);
    pages.push(posRequest<PosProductLookup[]>(`/pos/products?${withWarehouse(params)}`));
  }
  return (await Promise.all(pages)).flat();
}

export function getRecentProducts(
  registerId: string,
): Promise<PosProductLookup[]> {
  return posRequest<PosProductLookup[]>(
    `/pos/products/recent?${withWarehouse(new URLSearchParams({ registerId }))}`,
  );
}

/** A cashier gets own sales only; the API decides. */
export function listSales(
  page: number,
  search: string,
): Promise<Paginated<PosSaleListItem>> {
  const params = new URLSearchParams({ page: String(page), limit: "20" });
  if (search) params.set("search", search);
  return posRequest<Paginated<PosSaleListItem>>(`/admin/pos/sales?${params}`);
}

export function fetchCatalogPage(cursor?: string): Promise<PosCatalogPage> {
  const query = String(
    withWarehouse(new URLSearchParams(cursor ? { cursor } : {})),
  );
  return posRequest<PosCatalogPage>(
    `/pos/products/catalog${query && `?${query}`}`,
  );
}

export function getSale(id: string): Promise<PosSale> {
  return posRequest<PosSale>(`/pos/sales/${id}`);
}

export function getSaleByNumber(saleNumber: string): Promise<PosSale> {
  return posRequest<PosSale>(
    `/pos/sales/by-number/${encodeURIComponent(saleNumber.trim())}`,
  );
}

export function createSale(
  body: CreatePosSaleRequest,
  idempotencyKey: string,
): Promise<PosSale> {
  return posRequest<PosSale>("/pos/sales", {
    method: "POST",
    body,
    headers: { "Idempotency-Key": idempotencyKey },
    // A request that hangs ends as "no answer" and can be tried again safely.
    signal: AbortSignal.timeout(30_000),
  });
}

/** The sale recorded with this key, or null when the API has none. */
export async function findSaleByKey(key: string): Promise<PosSale | null> {
  try {
    return await posRequest<PosSale>(
      `/pos/sales/by-key/${encodeURIComponent(key)}`,
    );
  } catch (error) {
    const { status, message } = error as { status?: number; message?: string };
    // An API without this address answers 404 too, and that proves nothing.
    if (status === 404 && message === "POS satış bulunamadı") return null;
    throw error;
  }
}

/**
 * Whether the sale may have been recorded although this error came back. A
 * refusal such as 401 says nothing about an earlier try that got no answer.
 */
export function saleOutcomeUnknown(
  error: unknown,
  triedBefore: boolean,
): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status !== "number" || status === 0) return true;
  if (status === 408 || status >= 500) return true;
  return triedBefore && [401, 403, 429].includes(status);
}

export function createReturn(
  saleId: string,
  body: CreatePosReturnRequest,
  idempotencyKey: string,
): Promise<PosReturn> {
  return posRequest<PosReturn>(`/pos/sales/${saleId}/returns`, {
    method: "POST",
    body,
    headers: { "Idempotency-Key": idempotencyKey },
  });
}
