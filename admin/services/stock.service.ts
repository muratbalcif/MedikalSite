import { apiRequest } from "@/lib/api-client";
import type { PaginatedResponse } from "@/types/api";

export type Warehouse = {
  id: string;
  name: string;
  code: string;
  description: string | null;
  address: string | null;
  isDefault: boolean;
  isActive: boolean;
  productCount: number;
  totalQuantity: number;
};
export type Staff = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
};
export type WarehouseDetail = Warehouse & {
  users: Staff[];
  registers: { id: string; name: string; code: string }[];
};
export type WarehouseForm = {
  name: string;
  code: string;
  description: string;
  address: string;
};

export type StockState = "critical" | "out" | "below";
export type StockRow = {
  productId: string;
  name: string;
  sku: string;
  barcode: string | null;
  active: boolean;
  warehouseId: string;
  warehouseName: string;
  quantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  minimumQuantity: number;
  maximumQuantity: number | null;
};
export type StockProduct = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  exact: boolean;
  quantity: number;
  availableQuantity: number;
};
export type StockMovement = {
  id: string;
  productId: string;
  type: string;
  quantity: number;
  previousQuantity: number;
  newQuantity: number;
  unitCost: string | null;
  documentNumber: string | null;
  note: string | null;
  createdAt: string;
  createdByName: string | null;
  product: { name: string; sku: string };
  warehouse: { id: string; name: string };
};
export type StockValue = {
  quantity: number;
  withoutCost: number;
  costValue: string;
  retailValue: string;
};
export type StockOverview = {
  stockedProducts: number;
  criticalProducts: number;
  outOfStockProducts: number;
  todayIn: number;
  todayOut: number;
  value: StockValue;
};

export type TransferStatus =
  | "DRAFT"
  | "PENDING"
  | "APPROVED"
  | "COMPLETED"
  | "CANCELLED";
type WarehouseName = { id: string; name: string; code: string };
type Transfer = {
  id: string;
  referenceNumber: string;
  status: TransferStatus;
  description: string | null;
  createdAt: string;
  sourceWarehouse: WarehouseName;
  targetWarehouse: WarehouseName;
};
export type TransferListItem = Transfer & {
  productCount: number;
  totalQuantity: number;
};
export type TransferDetail = Transfer & {
  approvedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdBy: string | null;
  approvedBy: string | null;
  completedBy: string | null;
  cancelledBy: string | null;
  items: {
    id: string;
    productId: string;
    quantity: number;
    availableAtSource: number;
    product: { name: string; sku: string; barcode: string | null };
  }[];
};
export type TransferForm = {
  sourceWarehouseId: string;
  targetWarehouseId: string;
  status: "DRAFT" | "PENDING";
  description?: string;
  items: { productId: string; quantity: number }[];
};

export type CountStatus = "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type CountSummary = {
  total: number;
  counted: number;
  percent: number;
  missingProducts: number;
  missingQuantity: number;
  surplusProducts: number;
  surplusQuantity: number;
  difference: number;
};
export type StockCountItem = {
  id: string;
  productId: string;
  systemQuantity: number;
  countedQuantity: number | null;
  difference: number | null;
  product: { name: string; sku: string; barcode: string | null };
};
export type StockCount = {
  id: string;
  countNumber: string;
  status: CountStatus;
  description: string | null;
  createdAt: string;
  completedAt: string | null;
  warehouse: WarehouseName;
  summary: CountSummary;
};
export type StockCountDetail = StockCount & {
  createdBy: string | null;
  completedBy: string | null;
  items: PaginatedResponse<StockCountItem>;
};

type Query = Record<string, string | number | undefined>;
export function query(params: Query): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text && `?${text}`;
}
export const send = <T>(path: string, body?: unknown, method = "POST") =>
  apiRequest<T>(path, { method: method as "POST", body });

const WAREHOUSES = "/admin/warehouses";
const STOCK = "/admin/stock";

export const warehouseService = {
  list: () => apiRequest<Warehouse[]>(WAREHOUSES),
  get: (id: string) => apiRequest<WarehouseDetail>(`${WAREHOUSES}/${id}`),
  staff: () => apiRequest<Staff[]>(`${WAREHOUSES}/staff`),
  create: (body: WarehouseForm) => send<Warehouse>(WAREHOUSES, body),
  update: (id: string, body: Partial<WarehouseForm> & { isActive?: boolean }) =>
    send<Warehouse>(`${WAREHOUSES}/${id}`, body, "PATCH"),
  setDefault: (id: string) => send<Warehouse>(`${WAREHOUSES}/${id}/default`),
  setUsers: (id: string, userIds: string[]) =>
    send<WarehouseDetail>(`${WAREHOUSES}/${id}/users`, { userIds }, "PUT"),
  remove: (id: string) => send<void>(`${WAREHOUSES}/${id}`, undefined, "DELETE"),
};

export const stockService = {
  overview: (warehouseId?: string) =>
    apiRequest<StockOverview>(`${STOCK}/overview${query({ warehouseId })}`),
  list: (params: {
    page: number;
    warehouseId?: string;
    q?: string;
    state?: string;
  }) =>
    apiRequest<PaginatedResponse<StockRow>>(
      `${STOCK}${query({ ...params, limit: 50 })}`,
    ),
  products: (warehouseId: string, q: string) =>
    apiRequest<StockProduct[]>(`${STOCK}/products${query({ warehouseId, q })}`),
  movements: (params: {
    page: number;
    warehouseId?: string;
    productId?: string;
    q?: string;
    type?: string;
    from?: string;
    to?: string;
  }) =>
    apiRequest<PaginatedResponse<StockMovement>>(
      `${STOCK}/movements${query({ ...params, limit: 50 })}`,
    ),
  stockIn: (body: {
    requestId: string;
    warehouseId: string;
    type: string;
    documentNumber?: string;
    description?: string;
    items: { productId: string; quantity: number; unitCost?: number }[];
  }) => send<{ changed: number }>(`${STOCK}/in`, body),
  stockOut: (body: {
    requestId: string;
    warehouseId: string;
    reason: string;
    documentNumber?: string;
    description?: string;
    items: { productId: string; quantity: number }[];
  }) => send<{ changed: number }>(`${STOCK}/out`, body),
  adjust: (body: {
    warehouseId: string;
    productId: string;
    quantity: number;
    description: string;
  }) => send(`${STOCK}/adjust`, body),
  setLimits: (
    productId: string,
    body: {
      warehouseId: string;
      minimumQuantity: number;
      maximumQuantity: number | null;
    },
  ) => send(`${STOCK}/${productId}/limits`, body, "PATCH"),
  value: (warehouseId?: string) =>
    apiRequest<{
      total: StockValue;
      warehouses: (StockValue & {
        warehouseId: string;
        warehouseName: string;
      })[];
    }>(`${STOCK}/reports/value${query({ warehouseId })}`),
  movementTotals: (params: {
    warehouseId?: string;
    from?: string;
    to?: string;
  }) =>
    apiRequest<{ type: string; movements: number; change: number }[]>(
      `${STOCK}/reports/movements${query(params)}`,
    ),

  transfers: (params: { page: number; warehouseId?: string; status?: string }) =>
    apiRequest<PaginatedResponse<TransferListItem>>(
      `${STOCK}/transfers${query({ ...params, limit: 20 })}`,
    ),
  transfer: (id: string) =>
    apiRequest<TransferDetail>(`${STOCK}/transfers/${id}`),
  saveTransfer: (id: string | null, body: TransferForm) =>
    id
      ? send<TransferDetail>(`${STOCK}/transfers/${id}`, body, "PATCH")
      : send<TransferDetail>(`${STOCK}/transfers`, body),
  moveTransfer: (id: string, action: "approve" | "complete" | "cancel") =>
    send<TransferDetail>(`${STOCK}/transfers/${id}/${action}`),

  counts: (params: { page: number; warehouseId?: string; status?: string }) =>
    apiRequest<PaginatedResponse<StockCount>>(
      `${STOCK}/counts${query({ ...params, limit: 20 })}`,
    ),
  count: (id: string, params: { page: number; q?: string; state?: string }) =>
    apiRequest<StockCountDetail>(
      `${STOCK}/counts/${id}${query({ ...params, limit: 50 })}`,
    ),
  startCount: (body: { warehouseId: string; description?: string }) =>
    send<{ id: string }>(`${STOCK}/counts`, body),
  saveCount: (id: string, productId: string, countedQuantity: number) =>
    send<{ systemQuantity: number; difference: number }[]>(
      `${STOCK}/counts/${id}/items`,
      { items: [{ productId, countedQuantity }] },
      "PUT",
    ),
  closeCount: (id: string, action: "complete" | "cancel") =>
    send(`${STOCK}/counts/${id}/${action}`),
};
