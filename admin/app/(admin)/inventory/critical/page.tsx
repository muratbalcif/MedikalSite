"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { StockList } from "@/components/stock/stock-list";
import { StockPage } from "@/components/stock/stock-ui";

function Critical() {
  const state = useSearchParams().get("state");
  return (
    <StockPage
      title="Kritik Stoklar"
      description="Asgari stok, ürün ve depo bazında belirlenir."
      permission="stock.read"
    >
      <StockList
        critical
        initialState={state === "out" || state === "below" ? state : "critical"}
      />
    </StockPage>
  );
}

export default function CriticalStockPage() {
  return (
    <Suspense>
      <Critical />
    </Suspense>
  );
}
