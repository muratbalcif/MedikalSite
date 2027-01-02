"use client";

import { PaymentList } from "@/components/purchasing/payment-list";
import { StockPage } from "@/components/stock/stock-ui";

export default function SupplierPaymentsPage() {
  return (
    <StockPage
      title="Tedarikçi Ödemeleri"
      description="Yapılmış ödemelerin kaydı; bankaya talimat gönderilmez."
      permission="supplier.read"
    >
      <PaymentList />
    </StockPage>
  );
}
