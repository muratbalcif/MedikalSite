"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Choice,
  DateRange,
  ExportButtons,
  PurchaseWarehouse,
  SupplierChooser,
  type Chosen,
} from "@/components/purchasing/purchasing-ui";
import {
  Button,
  QueryState,
  StockPage,
  Table,
} from "@/components/stock/stock-ui";
import { reportCell } from "@/lib/print-report";
import { purchasingService } from "@/services/purchasing.service";

const REPORTS = {
  dates: "Tarihe göre satın alma",
  suppliers: "Tedarikçiye göre satın alma",
  products: "Ürüne göre satın alma",
  warehouses: "Depoya göre satın alma",
  vat: "KDV raporu",
  debts: "Tedarikçi borçları",
  payments: "Ödemeler",
  returns: "İadeler",
  costs: "Ürün maliyetleri",
};
const DATED = ["dates", "suppliers", "products", "warehouses", "vat", "payments", "returns"];
const PAGE = 50;

export default function PurchasingReportsPage() {
  const [kind, setKind] = useState("dates");
  const [filter, setFilter] = useState({
    from: "",
    to: "",
    warehouseId: "",
    period: "day",
  });
  const [supplier, setSupplier] = useState<Chosen>(null);
  const [shown, setShown] = useState(PAGE);
  const change = (next: Partial<typeof filter>) => {
    setShown(PAGE);
    setFilter((old) => ({ ...old, ...next }));
  };
  const dated = DATED.includes(kind);
  const byWarehouse = kind !== "debts" && kind !== "payments";
  const params = {
    from: dated ? filter.from : "",
    to: dated ? filter.to : "",
    warehouseId: byWarehouse ? filter.warehouseId : "",
    supplierId: dated ? supplier?.id : undefined,
    period: kind === "dates" ? filter.period : undefined,
  };
  const report = useQuery({
    queryKey: ["purchasing", "report", kind, params],
    queryFn: () => purchasingService.report(kind, params),
  });
  const data = report.data;
  return (
    <StockPage
      title="Satın Alma Raporları"
      description="Yalnız onaylı belgeler sayılır; iadeler net tutardan düşülür."
      permission="supplier.report"
      actions={<ExportButtons kind={kind} params={params} />}
    >
      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Choice
          label="Rapor"
          value={kind}
          options={REPORTS}
          onChange={(next) => {
            setKind(next);
            setShown(PAGE);
          }}
        />
        {dated ? (
          <DateRange from={filter.from} to={filter.to} onChange={change} />
        ) : null}
        {byWarehouse ? (
          <PurchaseWarehouse
            all
            value={filter.warehouseId}
            onChange={(warehouseId) => change({ warehouseId })}
          />
        ) : null}
        {kind === "dates" ? (
          <Choice
            label="Gruplama"
            value={filter.period}
            options={{ day: "Gün gün", month: "Ay ay" }}
            onChange={(period) => change({ period })}
          />
        ) : null}
        {dated ? <SupplierChooser value={supplier} onChange={setSupplier} /> : null}
      </div>
      <QueryState
        query={report}
        empty={!data?.rows.length}
        emptyText="Bu seçimde kayıt yok."
      >
        {data ? (
          <>
            <Table head={data.columns.map((column) => column.label)}>
              {data.rows.slice(0, shown).map((row, index) => (
                <tr key={index}>
                  {row.map((cell, i) => (
                    <td
                      key={i}
                      className={
                        data.columns[i]!.kind === "text"
                          ? ""
                          : "whitespace-nowrap tabular-nums"
                      }
                    >
                      {reportCell(cell, data.columns[i]!.kind)}
                    </td>
                  ))}
                </tr>
              ))}
            </Table>
            <div className="flex items-center justify-between text-sm text-slate-600">
              <span>Toplam {data.rows.length.toLocaleString("tr-TR")} satır</span>
              {shown < data.rows.length ? (
                <Button onClick={() => setShown((old) => old + 200)}>
                  Daha fazla göster
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </QueryState>
    </StockPage>
  );
}
