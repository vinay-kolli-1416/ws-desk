"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type CannedItem = {
  id: number;
  source: string;
  substitution: string;
  description?: string | false;
};

export function fillCannedClient(
  text: string,
  ctx: { agentName?: string; customerName?: string; ticketNumber?: string | number }
) {
  const agent = (ctx.agentName || "").split(/\s+/)[0] || ctx.agentName || "";
  const customer =
    (ctx.customerName || "").split(/\s+/)[0] || ctx.customerName || "";
  const ticket = ctx.ticketNumber != null ? String(ctx.ticketNumber) : "";
  return text
    .replace(/%attender\.name%/gi, agent)
    .replace(/%partner\.name%/gi, customer)
    .replace(/%customer\.name%/gi, customer)
    .replace(/%ticket\.number%/gi, ticket)
    .replace(/%ticket\.id%/gi, ticket)
    .replace(/\{\{agent\}\}/gi, agent)
    .replace(/\{\{customer\}\}/gi, customer)
    .replace(/\{\{ticket\}\}/gi, ticket)
    .replace(/\{\{1\}\}/g, customer || agent)
    .replace(/\{\{2\}\}/g, ticket || agent);
}

/**
 * Canned picker. Watches draft for `:query` or `/query` at end of text.
 * Odoo uses `:wsrefund`; `/` is kept as an alias.
 */
export function useCannedSlash(
  draft: string,
  items: CannedItem[],
  onInsert: (text: string) => void,
  ctx: { agentName?: string; customerName?: string; ticketNumber?: string | number }
) {
  const match = draft.match(/(?:^|\s)([:/])([a-zA-Z0-9_-]*)$/);
  const prefix = match ? match[1] : null;
  const query = match ? match[2].toLowerCase() : null;
  const open = query !== null;
  const filtered = useMemo(() => {
    if (!open) return [];
    return items
      .filter((c) => !query || c.source.toLowerCase().includes(query))
      .slice(0, 8);
  }, [items, open, query]);

  function pick(item: CannedItem) {
    const filled = fillCannedClient(item.substitution, ctx);
    const next = draft.replace(/(?:^|\s)[:/][a-zA-Z0-9_-]*$/, (m) =>
      m.startsWith(" ") ? ` ${filled}` : filled
    );
    onInsert(next.startsWith(" ") ? next.trimStart() : next);
  }

  return { open, query, filtered, pick, prefix };
}

export function CannedMenu({
  open,
  items,
  onPick,
  testId = "canned-menu",
}: {
  open: boolean;
  items: CannedItem[];
  onPick: (item: CannedItem) => void;
  testId?: string;
}) {
  if (!open || items.length === 0) return null;
  return (
    <div
      data-testid={testId}
      className="absolute bottom-full left-0 z-20 mb-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
    >
      {items.map((c) => (
        <button
          key={c.id}
          type="button"
          data-testid={`canned-item-${c.source}`}
          onClick={() => onPick(c)}
          className="flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-slate-50"
        >
          <span className="text-[13px] font-medium text-[#004E91]">
            :{c.source}
          </span>
          <span className="line-clamp-2 text-[12px] text-slate-500">
            {c.substitution}
          </span>
        </button>
      ))}
    </div>
  );
}

export function CannedBrowseButton({
  items,
  onPick,
  testId = "canned-browse",
}: {
  items: CannedItem[];
  onPick: (item: CannedItem) => void;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        data-testid={testId}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "rounded-lg px-2.5 py-1 text-[12px] font-medium",
          open ? "bg-white text-[#004E91] shadow-sm" : "text-slate-500 hover:bg-white"
        )}
        title="Canned responses (type : or /)"
      >
        :
      </button>
      {open ? (
        <div
          data-testid={`${testId}-menu`}
          className="absolute right-0 bottom-full z-30 mb-1 max-h-64 w-72 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
        >
          {items.slice(0, 40).map((c) => (
            <button
              key={c.id}
              type="button"
              data-testid={`canned-browse-${c.source}`}
              onClick={() => {
                onPick(c);
                setOpen(false);
              }}
              className="flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-slate-50"
            >
              <span className="text-[13px] font-medium text-[#004E91]">
                :{c.source}
              </span>
              <span className="line-clamp-2 text-[12px] text-slate-500">
                {c.substitution}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
