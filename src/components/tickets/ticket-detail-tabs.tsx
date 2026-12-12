"use client";

import * as React from "react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type TabId = "details" | "copilot";

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "details", label: "Details" },
  { id: "copilot", label: "Copilot" },
];

/**
 * Right-panel tabs from the Intercom reference. Details shows the validated AI
 * classification and corrections; Copilot hosts the grounded reply workflow.
 */
export function TicketDetailTabs({
  details,
  copilot,
}: {
  details: ReactNode;
  copilot: ReactNode;
}) {
  const [active, setActive] = React.useState<TabId>("details");

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
      <div
        role="tablist"
        aria-label="Ticket panel"
        className="flex items-center gap-1 border-b border-slate-200 px-2 pt-1.5"
      >
        {TABS.map((tab) => {
          const selected = active === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`ticket-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`ticket-panel-${tab.id}`}
              onClick={() => setActive(tab.id)}
              className={cn(
                "relative -mb-px rounded-t-md px-3 py-2 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/20",
                selected
                  ? "border-b-2 border-blue-600 text-slate-900"
                  : "border-b-2 border-transparent text-slate-500 hover:text-slate-800"
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id="ticket-panel-details"
        aria-labelledby="ticket-tab-details"
        hidden={active !== "details"}
        className="p-4"
      >
        {details}
      </div>
      <div
        role="tabpanel"
        id="ticket-panel-copilot"
        aria-labelledby="ticket-tab-copilot"
        hidden={active !== "copilot"}
        className="p-4"
      >
        {copilot}
      </div>
    </div>
  );
}

