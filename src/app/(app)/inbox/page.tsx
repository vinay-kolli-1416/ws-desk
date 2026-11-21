import { Suspense } from "react";
import { InboxApp } from "@/components/InboxApp";

export default function InboxPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-slate-400">Loading inbox…</p>}>
      <InboxApp />
    </Suspense>
  );
}
