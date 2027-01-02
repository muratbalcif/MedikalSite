import { MessageList } from "@/components/crm/crm-lists";
import { StockPage } from "@/components/stock/stock-ui";

export default function MessageHistoryPage() {
  return (
    <StockPage
      title="Mesaj Geçmişi"
      description="Hazırlanan bütün mesajlar ve sonuçları."
      permission="message.read"
    >
      <MessageList />
    </StockPage>
  );
}
