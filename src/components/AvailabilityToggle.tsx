"use client";

import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export function AvailabilityToggle({
  className,
  compact = false,
  onChange,
}: {
  className?: string;
  compact?: boolean;
  onChange?: (active: boolean) => void;
}) {
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/whatsapp/availability");
      const d = await r.json();
      if (d.myAvailability) setActive(Boolean(d.myAvailability.is_active));
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function toggle() {
    if (busy) return;
    setBusy(true);
    const next = !active;
    try {
      const r = await fetch("/api/whatsapp/availability", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: next }),
      });
      const d = await r.json();
      if (r.ok) {
        setActive(next);
        setNotice(d.notice || "");
        onChange?.(next);
        window.dispatchEvent(
          new CustomEvent("ws-availability", { detail: { active: next } })
        );
      } else {
        setNotice(d.error || "Could not update");
      }
    } finally {
      setBusy(false);
      setTimeout(() => setNotice(""), 4000);
    }
  }

  return (
    <div className={cn("flex flex-col items-end", className)}>
      <button
        type="button"
        data-testid="global-availability"
        aria-label={active ? "Availability: Active" : "Availability: Away"}
        disabled={busy}
        onClick={toggle}
        className={cn(
          "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition",
          active
            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
            : "border-slate-200 bg-white text-slate-600"
        )}
      >
        <span
          className={cn(
            "h-2 w-2 rounded-full",
            active ? "bg-emerald-500" : "bg-slate-400"
          )}
        />
        {compact ? (active ? "Active" : "Away") : `Availability · ${active ? "Active" : "Away"}`}
      </button>
      {notice ? (
        <span className="mt-1 max-w-[220px] text-right text-[10px] text-slate-500">
          {notice}
        </span>
      ) : null}
    </div>
  );
}
