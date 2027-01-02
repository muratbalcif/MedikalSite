"use client";

import { useRouter } from "next/navigation";
import { PurchaseForm } from "@/components/purchasing/purchase-form";
import { StockPage } from "@/components/stock/stock-ui";

export default function NewPurchasePage() {
  const router = useRouter();
  return (
    <StockPage
      title="Yeni Alış Faturası"
      description="Taslak olarak kaydedilir; stok ve borç onaydan sonra değişir."
      permission="purchasing.write"
    >
      <PurchaseForm onSaved={(id) => router.push(`/purchasing/invoices/${id}`)} />
    </StockPage>
  );
}
