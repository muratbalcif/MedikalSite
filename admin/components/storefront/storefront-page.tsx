"use client";

import type { ReactNode } from "react";
import { ModulePage } from "@/components/auth/module-page";

export function StorefrontPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <ModulePage permission="site.read">
      <div className="space-y-4">
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold">
            {title}
          </h2>
          <p className="text-sm text-slate-500">{description}</p>
        </div>
        {children}
      </div>
    </ModulePage>
  );
}
