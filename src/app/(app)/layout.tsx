import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { DemoBanner } from "@/components/DemoBanner";
import { Sidebar } from "@/components/Sidebar";
import { AppTopBar } from "@/components/AppTopBar";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) redirect("/login");

  return (
    <div className="flex h-screen flex-col md:flex-row">
      <Sidebar displayName={session.displayName} role={session.role} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <DemoBanner />
        <AppTopBar displayName={session.displayName} role={session.role} />
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-ws-bg">
          {children}
        </main>
      </div>
    </div>
  );
}
