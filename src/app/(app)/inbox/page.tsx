import { Suspense } from "react";
import { InboxWorkspace } from "@/components/InboxWorkspace";

export default function InboxPage() {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-ws-muted">Loading inbox…</p>}>
      <InboxWorkspace />
    </Suspense>
  );
}
