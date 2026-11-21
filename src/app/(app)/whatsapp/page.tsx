import { Suspense } from "react";
import { WhatsAppApp } from "@/components/WhatsAppApp";

export default function WhatsAppPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-slate-400">Loading WhatsApp…</p>}>
      <WhatsAppApp />
    </Suspense>
  );
}
