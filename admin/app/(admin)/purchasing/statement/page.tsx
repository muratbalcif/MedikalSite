"use client";

import { useState } from "react";
import {
  SupplierChooser,
  type Chosen,
} from "@/components/purchasing/purchasing-ui";
import { SupplierStatement } from "@/components/purchasing/supplier-statement";
import { StockPage } from "@/components/stock/stock-ui";

export default function StatementPage() {
  const [supplier, setSupplier] = useState<Chosen>(null);
  return (
    <StockPage
      title="Cari Ekstre"
      description="Bir tedarikçinin bütün hareketleri ve yürüyen bakiyesi."
      permission="supplier.read"
    >
      <div className="max-w-xl">
        <SupplierChooser value={supplier} onChange={setSupplier} />
      </div>
      {supplier ? (
        <SupplierStatement key={supplier.id} supplierId={supplier.id} />
      ) : (
        <p className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-slate-600">
          Ekstreyi görmek için tedarikçi seçin.
        </p>
      )}
    </StockPage>
  );
}
