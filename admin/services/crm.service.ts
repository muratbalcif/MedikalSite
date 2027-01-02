import { apiDownloadBlob, apiRequest } from "@/lib/api-client";
import type { Params, Report } from "@/services/purchasing.service";
import { query, send } from "@/services/stock.service";
import type { PaginatedResponse } from "@/types/api";

export type CustomerStage = "NEW" | "ACTIVE" | "FOLLOW_UP" | "PASSIVE";
export type Channel = "SMS" | "WHATSAPP";
export type CustomerRow = {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  type: "INDIVIDUAL" | "CORPORATE";
  stage: CustomerStage;
  city: string | null;
  tags: string[];
  owner: string | null;
  /** Null without the right to see accounts. */
  balance: string | null;
  createdAt: string;
};
export type Customer = {
  id: string;
  code: string;
  name: string;
  type: "INDIVIDUAL" | "CORPORATE";
  firstName: string;
  lastName: string;
  phone: string | null;
  secondPhone: string | null;
  email: string | null;
  city: string | null;
  district: string | null;
  address: string | null;
  birthDate: string | null;
  description: string | null;
  source: string | null;
  stage: CustomerStage;
  ownerId: string | null;
  owner: string | null;
  tags: string[];
  companyName: string | null;
  taxNumber: string | null;
  taxOffice: string | null;
  archivedAt: string | null;
  createdAt: string;
  isActive: boolean;
};
export type PartStatus =
  | "PENDING"
  | "PARTIAL"
  | "PAID"
  | "OVERDUE"
  | "CANCELLED";
export type Debt = {
  debtId: string | null;
  installmentId: string | null;
  position: number | null;
  count: number | null;
  source: "POS" | "ORDER" | "MANUAL" | "OTHER";
  label: string;
  date: string;
  dueDate: string | null;
  amount: string;
  open: string;
  status: PartStatus;
  canCollect: boolean;
};
export type Account = {
  totalSales: string;
  totalCollected: string;
  totalDebit: string;
  totalCredit: string;
  balance: string;
  overdue: string;
  allowCredit: boolean;
  creditLimit: string | null;
  creditLeft: string | null;
  paymentTermDays: number;
  debts: Debt[];
};
export type DebtRow = Debt & {
  customer: { id: string; code: string; name: string; phone: string | null };
};
export type Installment = Pick<
  Debt,
  "debtId" | "installmentId" | "position" | "count" | "label" | "dueDate" | "amount" | "open" | "status"
>;
export type Statement = {
  opening: string;
  closing: string;
  debit: string;
  credit: string;
  rows: {
    id: string;
    date: string;
    kind: string;
    number: string | null;
    debit: string;
    credit: string;
    balance: string;
    description: string;
    reference: string;
    isReversed: boolean;
  }[];
};
export type AccountRow = {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  balance: string;
  overdue: string;
  nextDue: string | null;
};
export type Collection = {
  id: string;
  code: string;
  paymentDate: string;
  amount: string;
  method: string;
  description: string | null;
  register: string | null;
  customer: { id: string; name: string };
  allocations: { label: string; installment: string | null; amount: string }[];
  onAccount: string;
  createdBy: string | null;
  reversedAt: string | null;
  reversedBy: string | null;
  reverseReason: string | null;
};
export type Device = {
  id: string;
  customerId: string;
  customer: string;
  brand: string;
  model: string;
  serialNumber: string | null;
  ear: string;
  status: string;
  soldAt: string | null;
  warrantyStart: string | null;
  warrantyEnd: string | null;
  price: string | null;
  posSaleId: string | null;
  saleNumber: string | null;
  note: string | null;
};
export type FollowUp = {
  id: string;
  customerId: string;
  customer: string;
  phone: string | null;
  kind: string;
  status: "OPEN" | "DONE" | "CANCELLED";
  appointment: boolean;
  date: string;
  time: string | null;
  overdue: boolean;
  assigneeId: string | null;
  assignee: string | null;
  description: string | null;
  result: string | null;
  isAuto: boolean;
  closedBy: string | null;
  closedAt: string | null;
};
export type SaleRow = {
  id: string;
  source: "POS" | "SALE" | "ORDER";
  number: string;
  createdAt: string;
  status: string;
  amount: string | null;
  returned: string | null;
};
export type TimelineRow = {
  kind: string;
  at: string;
  title: string | null;
  detail: string | null;
  amount: string | null;
  by: string | null;
};
export type Template = {
  id: string;
  name: string;
  body: string;
  commercial: boolean;
  isActive: boolean;
};
export type Message = {
  id: string;
  customerId: string;
  customer: string;
  channel: Channel;
  phone: string;
  body: string;
  commercial: boolean;
  template: string | null;
  status: string;
  attempts: number;
  error: string | null;
  provider: string | null;
  sendAt: string;
  sentAt: string | null;
  createdAt: string;
  createdBy: string | null;
};
export type Compose = {
  customerIds: string[];
  channel: Channel;
  templateId?: string;
  body?: string;
  commercial?: boolean;
};
export type Preview = {
  commercial: boolean;
  provider: string | null;
  messages: {
    customerId: string;
    name: string;
    phone: string | null;
    text: string;
    problem: string | null;
  }[];
};
export type CrmSettings = {
  businessName: string;
  autoTasks: boolean;
  channels: { channel: Channel; provider: string | null }[];
};
type ConsentState = {
  channel: Channel;
  commercial: boolean;
  blocked: boolean;
};
export type Consents = {
  current: ConsentState[];
  history: (ConsentState & {
    id: string;
    source: string;
    createdAt: string;
    createdBy: string | null;
  })[];
};
export type Overview = {
  customers: { total: number; active: number; recent: number };
  finance: {
    receivable: string;
    payable: string;
    overdue: string;
    overdueCustomers: number;
    collectedToday: string;
    collectedMonth: string;
    upcoming: DebtRow[];
  } | null;
  followUps: {
    open: number;
    overdue: number;
    today: number;
    appointments: number;
    overdueItems: FollowUp[];
    todayItems: FollowUp[];
    appointmentItems: FollowUp[];
  } | null;
  warranty: { count: number; items: Device[] } | null;
  latest: {
    kind: string;
    at: string;
    customerId: string;
    customer: string;
    title: string | null;
    amount: string | null;
  }[];
};
export type DocumentRow = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  createdAt: string;
};

const CRM = "/admin/crm";
const of = (id: string) => `${CRM}/customers/${id}`;
const list =
  <T, Extra = object>(path: string) =>
  (params: Params) =>
    apiRequest<PaginatedResponse<T> & Extra>(
      `${CRM}/${path}${query({ limit: 20, ...params })}`,
    );

export const crmService = {
  overview: () => apiRequest<Overview>(`${CRM}/overview`),
  staff: () => apiRequest<{ id: string; name: string }[]>(`${CRM}/staff`),

  customers: list<CustomerRow>("customers"),
  customer: (id: string) => apiRequest<Customer>(of(id)),
  duplicates: (phone: string, exceptId?: string) =>
    apiRequest<{ id: string; code: string; name: string }[]>(
      `${CRM}/customers/duplicates${query({ phone, exceptId })}`,
    ),
  saveCustomer: (id: string | null, body: object) =>
    id
      ? send<Customer>(of(id), body, "PATCH")
      : send<Customer>(`${CRM}/customers`, body),
  setCredit: (id: string, body: object) =>
    send(`${of(id)}/credit`, body, "PUT"),
  archive: (id: string, archived: boolean) =>
    send<Customer>(`${of(id)}/${archived ? "archive" : "unarchive"}`),
  sales: (id: string, page: number) =>
    apiRequest<PaginatedResponse<SaleRow>>(
      `${of(id)}/sales${query({ page, limit: 20 })}`,
    ),
  timeline: (id: string) => apiRequest<TimelineRow[]>(`${of(id)}/timeline`),
  notes: (id: string) =>
    apiRequest<
      { id: string; text: string; createdAt: string; createdBy: string | null }[]
    >(`${of(id)}/notes`),
  addNote: (id: string, text: string) => send(`${of(id)}/notes`, { text }),
  documents: (id: string) => apiRequest<DocumentRow[]>(`${of(id)}/documents`),
  addDocument: (id: string, file: File) => {
    const body = new FormData();
    body.set("file", file);
    return send(`${of(id)}/documents`, body);
  },
  openDocument: (id: string, row: DocumentRow) =>
    apiDownloadBlob(`${of(id)}/documents/${row.id}`, {
      filename: row.name,
      accept: "*/*",
    }),
  archiveDocument: (id: string, documentId: string) =>
    send(`${of(id)}/documents/${documentId}`, undefined, "DELETE"),

  accounts: list<AccountRow>("accounts"),
  debts: list<DebtRow, { openTotal: string }>("debts"),
  account: (id: string) => apiRequest<Account>(`${of(id)}/account`),
  statement: (id: string, range: Params) =>
    apiRequest<Statement>(`${of(id)}/statement${query(range)}`),
  installments: (id: string) =>
    apiRequest<Installment[]>(`${of(id)}/installments`),
  createPlan: (id: string, body: object) =>
    send<Installment[]>(`${of(id)}/installments`, body),
  cancelPlan: (id: string, debtId: string) =>
    send(`${of(id)}/installments/${debtId}/cancel`),
  payments: list<Collection, { amountTotal: string }>("payments"),
  collect: (body: object) =>
    send<{ code: string; balance: string; onAccount: string }>(
      `${CRM}/payments`,
      body,
    ),
  reversePayment: (id: string, reason: string) =>
    send(`${CRM}/payments/${id}/reverse`, { reason }),
  /** The ledger's own corrections, used by the finance screens too. */
  adjust: (body: object) => send("/admin/accounting/adjustment", body),
  reverseEntry: (customerId: string, originalReference: string, note: string) =>
    send("/admin/accounting/reversal", { customerId, originalReference, note }),

  devices: list<Device>("devices"),
  saveDevice: (customerId: string, id: string | null, body: object) =>
    id
      ? send(`${CRM}/devices/${id}`, body, "PATCH")
      : send(`${of(customerId)}/devices`, body),

  followUps: list<FollowUp>("follow-ups"),
  appointments: list<FollowUp>("appointments"),
  saveFollowUp: (id: string | null, body: object) =>
    id
      ? send(`${CRM}/follow-ups/${id}`, body, "PATCH")
      : send(`${CRM}/follow-ups`, body),
  completeFollowUp: (id: string, body: object) =>
    send(`${CRM}/follow-ups/${id}/complete`, body),
  cancelFollowUp: (id: string, reason: string) =>
    send(`${CRM}/follow-ups/${id}/cancel`, { reason }),
  followUpHistory: (id: string) =>
    apiRequest<{ action: string; at: string; by: string | null }[]>(
      `${CRM}/follow-ups/${id}/history`,
    ),
  makeTasks: () =>
    send<{ created: number; closed: number }>(`${CRM}/follow-ups/auto`),

  messages: list<Message>("messages"),
  preview: (body: Compose) => send<Preview>(`${CRM}/messages/preview`, body),
  sendMessages: (body: Compose & { requestId: string; sendAt?: string }) =>
    send<{ queued: number; skipped: { name: string; reason: string }[] }>(
      `${CRM}/messages`,
      body,
    ),
  cancelMessage: (id: string) => send(`${CRM}/messages/${id}/cancel`),
  retryMessage: (id: string) => send(`${CRM}/messages/${id}/retry`),
  templates: () => apiRequest<Template[]>(`${CRM}/message-templates`),
  saveTemplate: (id: string | null, body: Omit<Template, "id">) =>
    id
      ? send(`${CRM}/message-templates/${id}`, body, "PUT")
      : send(`${CRM}/message-templates`, body),
  settings: () => apiRequest<CrmSettings>(`${CRM}/settings`),
  saveSettings: (body: { businessName: string; autoTasks: boolean }) =>
    send<CrmSettings>(`${CRM}/settings`, body, "PUT"),
  consents: (id: string) => apiRequest<Consents>(`${of(id)}/consents`),
  setConsent: (id: string, body: ConsentState & { source: string }) =>
    send<Consents>(`${of(id)}/consents`, body),

  report: (kind: string, params: Params) =>
    apiRequest<Report>(`${CRM}/reports/${kind}${query(params)}`),
  excel: (kind: string, params: Params) =>
    apiDownloadBlob(`${CRM}/reports/${kind}/excel${query(params)}`, {
      filename: `musteri-${kind}.xlsx`,
      accept: "*/*",
    }),
};
