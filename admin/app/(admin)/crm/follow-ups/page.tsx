"use client";

import { useState } from "react";
import { FollowUpDialog } from "@/components/crm/care-dialogs";
import { FollowUpList } from "@/components/crm/crm-lists";
import { Button, StockPage } from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";

export default function FollowUpsPage() {
  const { can } = usePermissions();
  const [open, setOpen] = useState(false);
  return (
    <StockPage
      title="Müşteri Takipleri"
      description="Yapılacak görüşme, bakım ve kontroller."
      permission="customer.followup"
      actions={
        can("customer.followup") ? (
          <Button tone="primary" onClick={() => setOpen(true)}>
            Yeni takip
          </Button>
        ) : null
      }
    >
      <FollowUpList />
      {open ? <FollowUpDialog onClose={() => setOpen(false)} /> : null}
    </StockPage>
  );
}
