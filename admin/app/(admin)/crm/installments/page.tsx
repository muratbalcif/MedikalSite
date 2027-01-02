import { DebtList } from "@/components/crm/crm-lists";
import { StockPage } from "@/components/stock/stock-ui";

export default function InstallmentsPage() {
  return (
    <StockPage
      title="Taksit Takibi"
      description="Ödemesi süren taksitler, vade sırasıyla."
      permission="customer.statement"
    >
      <DebtList state="installments" emptyText="Bekleyen taksit yok." />
    </StockPage>
  );
}
