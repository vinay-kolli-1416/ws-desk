import { Suspense } from "react";
import { WhatsAppWorkspace } from "@/components/WhatsAppWorkspace";

export default function WhatsAppPage() {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-slate-500">Loading WhatsApp…</p>}>
      <WhatsAppWorkspace />
    </Suspense>
  );
}
