import { apiDownloadBlob, apiRequest } from "@/lib/api-client";
import { query, send } from "@/services/stock.service";
import type { PaginatedResponse } from "@/types/api";

export type Supplier = {
  id: string;
  code: string;
  name: string;
  contactName: string | null;
  taxOffice: string | null;
  taxNumber: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  purchased: string;
  returned: string;
  paid: string;
  /** Positive: we owe the supplier. */
  balance: string;
};
export type SupplierForm = Record<
  | "name"
  | "contactName"
  | "taxOffice"
  | "taxNumber"
  | "phone"
  | "email"
  | "address"
  | "notes",
  string
>;
export type PurchaseStatus = "DRAFT" | "APPROVED" | "CANCELLED";
export type PurchaseType = "PURCHASE" | "RETURN";
export type PurchaseHeader = {
  id: string;
  code: string;
  type: PurchaseType;
  status: PurchaseStatus;
  invoiceNumber: string | null;
  invoiceDate: string;
  dueDate: string | null;
  grandTotal: string;
};
type Named = { id: string; name: string };
export type PurchaseListItem = PurchaseHeader & {
  supplier: Named;
  warehouse: Named;
  productCount: number;
};
export type PurchaseLine = {
  id: string;
  product: Named & { sku: string; barcode: string | null };
  quantity: number;
  returnedQuantity: number;
  unitPrice: string;
  discountRate: string;
  taxRate: string;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  total: string;
  unitCost: string;
};
export type PurchaseDetail = PurchaseHeader & {
  description: string | null;
  returnReason: string | null;
  cancelReason: string | null;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  paid: string;
  returned: string;
  remaining: string;
  supplier: Named & { code: string; isActive: boolean };
  warehouse: Named;
  original: { id: string; code: string } | null;
  createdAt: string;
  approvedAt: string | null;
  cancelledAt: string | null;
  createdBy: string | null;
  approvedBy: string | null;
  cancelledBy: string | null;
  items: PurchaseLine[];
  returns: PurchaseHeader[];
  payments: {
    id: string;
    code: string;
    paymentDate: string;
    amount: string;
    method: string;
    isReversed: boolean;
  }[];
  movements: {
    id: string;
    type: string;
    productId: string;
    previousQuantity: number;
    newQuantity: number;
    createdAt: string;
  }[];
};
export type PurchaseProduct = Named & {
  sku: string;
  barcode: string | null;
  exact: boolean;
  vatRate: string;
  lastCost: string | null;
  averageCost: string | null;
};
export type PurchaseForm = {
  supplierId: string;
  warehouseId: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate?: string;
  description?: string;
  items: {
    productId: string;
    quantity: number;
    unitPrice: string;
    discountRate: string;
    taxRate: string;
  }[];
};
export type SupplierPayment = {
  id: string;
  code: string;
  paymentDate: string;
  amount: string;
  method: string;
  description: string | null;
  supplier: Named;
  invoice: { id: string; code: string; invoiceNumber: string | null } | null;
  createdBy: string | null;
  reversedAt: string | null;
  reversedBy: string | null;
  reverseReason: string | null;
};
export type OpenInvoice = {
  id: string;
  code: string;
  supplierId: string;
  supplierName: string;
  invoiceNumber: string;
  dueDate: string | null;
  grandTotal: string;
  remaining: string;
};
export type Statement = {
  supplier: Supplier;
  opening: string;
  closing: string;
  debit: string;
  credit: string;
  rows: {
    id: string;
    type: string;
    date: string;
    description: string;
    debit: string;
    credit: string;
    balance: string;
    documentId: string | null;
    isReversal: boolean;
    isReversed: boolean;
    createdBy: string | null;
  }[];
};
export type PurchasingOverview = {
  totalPurchases: string;
  monthPurchases: string;
  totalReturns: string;
  openDebt: string;
  paid: string;
  pendingInvoices: number;
  topSuppliers: (Named & { total: string })[];
  latestInvoices: PurchaseListItem[];
  upcomingPayments: (OpenInvoice & { overdue: boolean })[];
};
export type Report = {
  title: string;
  columns: { label: string; kind: "text" | "money" | "number" | "date" }[];
  rows: (string | number | null)[][];
};
export type Params = Record<string, string | number | undefined>;

const SUPPLIERS = "/admin/suppliers";
const PURCHASING = "/admin/purchasing";

export const supplierService = {
  list: (params: Params) =>
    apiRequest<PaginatedResponse<Supplier>>(
      `${SUPPLIERS}${query({ limit: 20, ...params })}`,
    ),
  get: (id: string) => apiRequest<Supplier>(`${SUPPLIERS}/${id}`),
  save: (id: string | null, body: Partial<SupplierForm & { isActive: boolean }>) =>
    id
      ? send<Supplier>(`${SUPPLIERS}/${id}`, body, "PATCH")
      : send<Supplier>(SUPPLIERS, body),
  products: (id: string) =>
    apiRequest<
      {
        productId: string;
        name: string;
        sku: string;
        quantity: number;
        total: string;
        lastCost: string;
        lastDate: string;
      }[]
    >(`${SUPPLIERS}/${id}/products`),
  openInvoices: (id: string) =>
    apiRequest<OpenInvoice[]>(`${SUPPLIERS}/${id}/open-invoices`),
  statement: (id: string, range: Params) =>
    apiRequest<Statement>(`${SUPPLIERS}/${id}/statement${query(range)}`),
  adjust: (
    id: string,
    body: {
      requestId: string;
      side: string;
      amount: string;
      date: string;
      description: string;
    },
  ) => send(`${SUPPLIERS}/${id}/adjustments`, body),
  reverseAdjustment: (id: string, reason: string) =>
    send(`${SUPPLIERS}/transactions/${id}/reverse`, { reason }),
  payments: (params: Params) =>
    apiRequest<PaginatedResponse<SupplierPayment>>(
      `${SUPPLIERS}/payments${query({ limit: 20, ...params })}`,
    ),
  pay: (body: {
    requestId: string;
    supplierId: string;
    invoiceId?: string;
    paymentDate: string;
    amount: string;
    method: string;
    description?: string;
  }) => send<{ code: string }>(`${SUPPLIERS}/payments`, body),
  reversePayment: (id: string, reason: string) =>
    send(`${SUPPLIERS}/payments/${id}/reverse`, { reason }),
};

const INVOICES = `${PURCHASING}/invoices`;
export const purchasingService = {
  overview: () => apiRequest<PurchasingOverview>(`${PURCHASING}/overview`),
  warehouses: () =>
    apiRequest<(Named & { isActive: boolean })[]>(`${PURCHASING}/warehouses`),
  products: (q: string) =>
    apiRequest<PurchaseProduct[]>(`${PURCHASING}/products${query({ q })}`),
  list: (params: Params) =>
    apiRequest<PaginatedResponse<PurchaseListItem>>(
      `${INVOICES}${query({ limit: 20, ...params })}`,
    ),
  get: (id: string) => apiRequest<PurchaseDetail>(`${INVOICES}/${id}`),
  create: (body: PurchaseForm & { requestId: string }) =>
    send<PurchaseDetail>(INVOICES, body),
  update: (id: string, body: PurchaseForm) =>
    send<PurchaseDetail>(`${INVOICES}/${id}`, body, "PUT"),
  approve: (id: string) => send<PurchaseDetail>(`${INVOICES}/${id}/approve`),
  cancel: (id: string, reason: string) =>
    send<PurchaseDetail>(`${INVOICES}/${id}/cancel`, { reason }),
  giveBack: (
    id: string,
    body: {
      requestId: string;
      warehouseId?: string;
      invoiceNumber?: string;
      invoiceDate: string;
      reason: string;
      items: { itemId: string; quantity: number }[];
    },
  ) => send<PurchaseDetail>(`${INVOICES}/${id}/returns`, body),
  report: (kind: string, params: Params) =>
    apiRequest<Report>(`${PURCHASING}/reports/${kind}${query(params)}`),
  excel: (kind: string, params: Params) =>
    apiDownloadBlob(`${PURCHASING}/reports/${kind}/excel${query(params)}`, {
      filename: `satin-alma-${kind}.xlsx`,
      accept: "*/*",
    }),
};
