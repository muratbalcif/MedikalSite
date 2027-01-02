import { DebtList } from "@/components/crm/crm-lists";
import { StockPage } from "@/components/stock/stock-ui";

export default function CreditSalesPage() {
  return (
    <StockPage
      title="Veresiye Satışlar"
      description="Henüz kapanmamış veresiye satışlar ve açık borçlar."
      permission="customer.statement"
    >
      <DebtList state="open" emptyText="Açık veresiye yok." />
    </StockPage>
  );
}
