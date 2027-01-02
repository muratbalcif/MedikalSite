"use client";

import { useState } from "react";
import { CollectDialog } from "@/components/crm/account-dialogs";
import { PaymentList } from "@/components/crm/crm-lists";
import { Button, StockPage } from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";

export default function CollectionsPage() {
  const { can } = usePermissions();
  const [open, setOpen] = useState(false);
  return (
    <StockPage
      title="Tahsilatlar"
      description="Müşterilerden alınan ödemeler. Silinmez; hata geri alınarak düzeltilir."
      permission="customer.statement"
      actions={
        can("customer.payment") ? (
          <Button tone="primary" onClick={() => setOpen(true)}>
            Tahsilat al
          </Button>
        ) : null
      }
    >
      <PaymentList />
      {open ? <CollectDialog onClose={() => setOpen(false)} /> : null}
    </StockPage>
  );
}
