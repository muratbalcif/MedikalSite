/** Types matching Nest API DTOs (api/src/modules/…). */

export type PosPaymentMethod =
  | "CASH"
  | "CARD"
  | "BANK_TRANSFER"
  | "ON_ACCOUNT";

export type PosPaymentStatus = "COMPLETED" | "PENDING" | "FAILED" | "REFUNDED";
export type PosSaleStatus = "COMPLETED" | "CANCELLED" | "REFUNDED";

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  userType: string;
  status: string;
  roles: string[];
  permissions: string[];
}

export interface AuthTokensResponse {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
}

export interface PosRegister {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
  openedAt: string | null;
  closedAt: string | null;
  /**
   * Warehouses this user may sell from, the default first. Missing while the
   * API is older than this client.
   */
  warehouses?: PosWarehouse[];
}

export interface PosWarehouse {
  id: string;
  name: string;
}

export interface PosProductLookup {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  vatRate: string;
  unitPrice: string | null;
  availableStock: number;
  /** Missing while the API is older than this client. */
  brand?: string | null;
  /** Missing while the API is older than this client. */
  category?: {
    id: string;
    name: string;
    path?: { id: string; name: string }[];
  } | null;
  model?: string | null;
  imageUrl?: string | null;
}

export interface PosCatalogPage {
  items: PosProductLookup[];
  nextCursor: string | null;
}

export interface PosPerson {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
}

export interface PosAccountSnapshot {
  balance: string;
  currency: string;
  creditLimit: string | null;
  allowCredit: boolean;
}

export interface PosSaleItem {
  id: string;
  productId: string | null;
  productName: string;
  sku: string;
  barcode: string | null;
  quantity: number;
  returnedQuantity?: number;
  returnableQuantity?: number;
  unitPrice: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  lineSubtotal: string;
  lineTotal: string;
}

export interface PosPayment {
  id: string;
  method: PosPaymentMethod;
  amount: string;
  status: PosPaymentStatus;
  referenceNumber: string | null;
  createdAt: string;
}

export interface PosSale {
  id: string;
  saleNumber: string;
  registerId: string;
  userId: string;
  customerId: string | null;
  status: PosSaleStatus;
  currency: string;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  grandTotal: string;
  note: string | null;
  idempotencyKey: string | null;
  completedAt: string | null;
  createdAt: string;
  items: PosSaleItem[];
  payments: PosPayment[];
  customer: PosPerson | null;
  cashier: PosPerson | null;
  register: PosRegister | null;
  account: PosAccountSnapshot | null;
}

export interface CreatePosSaleItem {
  productId: string;
  quantity: number;
  discountAmount?: number;
}

export interface CreatePosPayment {
  method: PosPaymentMethod;
  amount: number;
  referenceNumber?: string;
}

export interface CreatePosSaleRequest {
  registerId: string;
  warehouseId?: string;
  customerId?: string | null;
  items: CreatePosSaleItem[];
  payments: CreatePosPayment[];
  cartDiscountAmount?: number;
  cartDiscountPercent?: number;
  note?: string;
  /** Of the part on account; without it the terms of the customer count. */
  dueDate?: string;
}

export type CollectionMethod = "CASH" | "CREDIT_CARD" | "HAVALE" | "EFT";

/** GET /pos/customers/:id/account */
export interface CustomerAccount {
  balance: string;
  overdue: string;
  allowCredit: boolean;
  creditLimit: string | null;
  creditLeft: string | null;
  debts: Array<{
    debtId: string | null;
    installmentId: string | null;
    position: number | null;
    count: number | null;
    label: string;
    dueDate: string | null;
    open: string;
    status: "PENDING" | "PARTIAL" | "PAID" | "OVERDUE";
  }>;
}

export interface CollectPaymentRequest {
  requestId: string;
  registerId: string;
  amount: string;
  method: CollectionMethod;
  description?: string;
}

/** Row of GET /admin/pos/sales. */
export interface PosSaleListItem {
  id: string;
  saleNumber: string;
  createdAt: string;
  registerName: string;
  cashierName: string;
  customerName: string | null;
  grandTotal: string;
  status: PosSaleStatus;
  paymentMethods: PosPaymentMethod[];
}

export interface PosReturn {
  id: string;
  saleId: string;
  saleNumber: string;
  totalAmount: string;
  saleStatus: PosSaleStatus;
  createdAt: string;
}

export interface CreatePosReturnRequest {
  /** `restock: false` refunds damaged goods without putting them back. */
  items: Array<{ saleItemId: string; quantity: number; restock?: false }>;
  reason?: string;
  note?: string;
}

export interface CustomerListItem {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  userType: string;
  status: string;
  companyName: string | null;
  balance: string;
  orderCount: number;
  totalSpent: string;
  createdAt: string;
}

export interface Paginated<T> {
  items: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface CustomerDetail {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  userType: string;
  status: string;
  corporate?: {
    companyName: string;
    allowCredit: boolean;
    creditLimit: string | null;
  } | null;
  account?: {
    balance: string;
    creditLimit?: string | null;
    allowCredit?: boolean;
  };
}

export interface ApiErrorBody {
  statusCode?: number;
  message?: string | string[];
  error?: string;
}
