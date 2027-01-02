"use client";

import { useState } from "react";
import { FollowUpDialog } from "@/components/crm/care-dialogs";
import { FollowUpList } from "@/components/crm/crm-lists";
import { Button, StockPage } from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";

export default function AppointmentsPage() {
  const { can } = usePermissions();
  const [open, setOpen] = useState(false);
  return (
    <StockPage
      title="Randevular"
      description="Saati belli olan görüşmeler."
      permission="customer.appointment"
      actions={
        can("customer.followup") ? (
          <Button tone="primary" onClick={() => setOpen(true)}>
            Yeni randevu
          </Button>
        ) : null
      }
    >
      <FollowUpList appointments />
      {open ? <FollowUpDialog appointment onClose={() => setOpen(false)} /> : null}
    </StockPage>
  );
}
