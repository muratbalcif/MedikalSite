"use client";

import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { StockPage } from "@/components/stock/stock-ui";
import { TransferForm } from "@/components/stock/transfer-form";

export default function NewTransferPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  return (
    <StockPage
      title="Yeni Transfer"
      description="Stok, transfer tamamlanınca yer değiştirir."
      permission="stock.transfer"
    >
      <TransferForm
        onSaved={(saved) => {
          void queryClient.invalidateQueries({ queryKey: ["stock"] });
          router.replace(`/inventory/transfers/${saved.id}`);
        }}
      />
    </StockPage>
  );
}
