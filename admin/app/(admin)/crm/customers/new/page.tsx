"use client";

import { useRouter } from "next/navigation";
import { CustomerForm } from "@/components/crm/customer-form";
import { StockPage } from "@/components/stock/stock-ui";

export default function NewCustomerPage() {
  const router = useRouter();
  return (
    <StockPage
      title="Yeni Müşteri"
      description="Müşteri numarası otomatik verilir."
      permission="customer.update"
    >
      <CustomerForm
        onSaved={(customer) => router.push(`/crm/customers/${customer.id}`)}
      />
    </StockPage>
  );
}
