"use client";

import { useState } from "react";
import { DeviceDialog } from "@/components/crm/care-dialogs";
import { DeviceList } from "@/components/crm/crm-lists";
import { Button, StockPage } from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";

export default function DevicesPage() {
  const { can } = usePermissions();
  const [open, setOpen] = useState(false);
  return (
    <StockPage
      title="Cihaz Takibi"
      description="Müşterilerdeki cihazlar, durumları ve garantileri."
      permission="customer.device.read"
      actions={
        can("customer.device.write") ? (
          <Button tone="primary" onClick={() => setOpen(true)}>
            Cihaz ekle
          </Button>
        ) : null
      }
    >
      <DeviceList />
      {open ? <DeviceDialog onClose={() => setOpen(false)} /> : null}
    </StockPage>
  );
}
