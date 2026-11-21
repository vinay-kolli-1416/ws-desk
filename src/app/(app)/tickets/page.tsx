import { Suspense } from "react";
import { TicketsWorkspace } from "@/components/TicketsWorkspace";

export default function TicketsPage() {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-slate-500">Loading tickets…</p>}>
      <TicketsWorkspace />
    </Suspense>
  );
}
