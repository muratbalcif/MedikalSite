import { StockList } from "@/components/stock/stock-list";
import { StockPage } from "@/components/stock/stock-ui";

export default function ProductStocksPage() {
  return (
    <StockPage
      title="Ürün Stokları"
      description="Kullanılabilir = stok − siparişlere ayrılan."
      permission="stock.read"
    >
      <StockList />
    </StockPage>
  );
}
