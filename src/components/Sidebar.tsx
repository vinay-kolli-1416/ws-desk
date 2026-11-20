"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Inbox,
  LayoutDashboard,
  MessageCircle,
  LogOut,
  Menu,
  X,
} from "lucide-react";
import { Suspense, useState } from "react";
import { cn } from "@/lib/utils";
import { roleLabel, type UserRole } from "@/lib/roles";

function SidebarNav({
  displayName,
  role,
  onNavigate,
}: {
  displayName: string;
  role: UserRole;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const view = searchParams.get("view");

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  const items = [
    {
      href: "/inbox",
      label: "Inbox",
      icon: Inbox,
      active: pathname.startsWith("/inbox") && view !== "whatsapp",
    },
    {
      href: "/inbox?view=whatsapp",
      label: "WhatsApp",
      icon: MessageCircle,
      active: pathname.startsWith("/inbox") && view === "whatsapp",
    },
    {
      href: "/dashboard",
      label: "Dashboard",
      icon: LayoutDashboard,
      active: pathname.startsWith("/dashboard"),
    },
  ];

  return (
    <aside className="flex h-full w-[220px] flex-col bg-ws-deep text-white">
      <div className="border-b border-white/10 px-4 py-5">
        <Image
          src="/ws-logo-white.png"
          alt="WaterScience"
          width={160}
          height={20}
          className="h-5 w-auto"
          priority
        />
        <p className="mt-2 text-[11px] uppercase tracking-[0.14em] text-white/50">
          Helpdesk
        </p>
      </div>

      <nav className="flex-1 space-y-0.5 px-2 py-3">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              className={cn(
                "relative flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition",
                item.active
                  ? "bg-white/10 text-white"
                  : "text-white/70 hover:bg-white/5 hover:text-white"
              )}
            >
              {item.active ? (
                <span className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-r bg-emerald-400" />
              ) : null}
              <Icon className="h-4 w-4 shrink-0 opacity-80" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-3">
        <div className="flex items-center gap-2.5 rounded-md px-2 py-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-ws-blue text-xs font-semibold">
            {displayName.slice(0, 1)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium" data-testid="user-name">
              {displayName}
            </p>
            <p
              className="truncate text-[11px] text-white/50"
              data-testid="user-role"
            >
              {roleLabel(role)}
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            title="Sign out"
            className="rounded p-1.5 text-white/60 hover:bg-white/10 hover:text-white"
            data-testid="logout"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}

export function Sidebar({
  displayName = "Agent",
  role = "agent",
}: {
  displayName?: string;
  role?: UserRole;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <div className="hidden h-full md:block">
        <Suspense fallback={<div className="h-full w-[220px] bg-ws-deep" />}>
          <SidebarNav displayName={displayName} role={role} />
        </Suspense>
      </div>
      <div className="flex items-center justify-between border-b border-ws-border bg-ws-deep px-3 py-2 text-white md:hidden">
        <Image
          src="/ws-logo-white.png"
          alt="WaterScience"
          width={140}
          height={18}
          className="h-4 w-auto"
        />
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="rounded p-1.5 hover:bg-white/10"
          aria-label="Menu"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
      {open ? (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            className="absolute inset-0 bg-black/40"
            onClick={() => setOpen(false)}
            aria-label="Close"
          />
          <div className="absolute left-0 top-0 h-full shadow-soft">
            <Suspense fallback={null}>
              <SidebarNav
                displayName={displayName}
                role={role}
                onNavigate={() => setOpen(false)}
              />
            </Suspense>
          </div>
        </div>
      ) : null}
    </>
  );
}
