import { DebtList } from "@/components/crm/crm-lists";
import { StockPage } from "@/components/stock/stock-ui";

export default function OverduePage() {
  return (
    <StockPage
      title="Gecikmiş Borçlar"
      description="Vadesi geçmiş borç ve taksitler."
      permission="customer.statement"
    >
      <DebtList state="overdue" emptyText="Gecikmiş borç yok." />
    </StockPage>
  );
}
