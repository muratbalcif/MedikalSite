import type { SelectedCustomer } from "../store/pos-store";
import { posRequest } from "./http";
import type {
  CollectPaymentRequest,
  CustomerAccount,
  CustomerDetail,
  CustomerListItem,
  Paginated,
} from "../types/api";

export function searchCustomers(
  search: string,
  page = 1,
  limit = 20,
): Promise<Paginated<CustomerListItem>> {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (search.trim()) params.set("search", search.trim());
  return posRequest<Paginated<CustomerListItem>>(
    `/admin/customers?${params.toString()}`,
  );
}

export function getCustomerDetail(id: string): Promise<CustomerDetail> {
  return posRequest<CustomerDetail>(`/admin/customers/${id}`);
}

export function getCustomerAccount(id: string): Promise<CustomerAccount> {
  return posRequest<CustomerAccount>(`/pos/customers/${id}/account`);
}

/** The same `requestId` is recorded once, so it can be sent again. */
export function collectPayment(
  id: string,
  body: CollectPaymentRequest,
): Promise<{ code: string; balance: string; onAccount: string }> {
  return posRequest(`/pos/customers/${id}/payments`, {
    method: "POST",
    body,
    signal: AbortSignal.timeout(30_000),
  });
}

export async function getSelectedCustomer(
  id: string,
): Promise<SelectedCustomer> {
  const detail = await getCustomerDetail(id);
  return {
    id,
    name:
      detail.corporate?.companyName ||
      `${detail.firstName} ${detail.lastName}`.trim(),
    phone: detail.phone,
    balance: detail.account?.balance ?? null,
    creditLimit:
      detail.corporate?.creditLimit ?? detail.account?.creditLimit ?? null,
    allowCredit:
      detail.corporate?.allowCredit ?? detail.account?.allowCredit ?? false,
  };
}
