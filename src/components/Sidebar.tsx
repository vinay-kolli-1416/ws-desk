"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Inbox,
  LayoutDashboard,
  MessageCircle,
  LogOut,
  Menu,
  X,
  MessageSquareText,
} from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { isManager, roleLabel, type UserRole } from "@/lib/roles";

function Nav({
  displayName,
  role,
  onNavigate,
}: {
  displayName: string;
  role: UserRole;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  const items = [
    {
      href: "/inbox",
      label: "Inbox",
      icon: Inbox,
      active: pathname.startsWith("/inbox") || pathname.startsWith("/tickets"),
    },
    {
      href: "/whatsapp",
      label: "WhatsApp",
      icon: MessageCircle,
      active: pathname.startsWith("/whatsapp"),
    },
    {
      href: "/dashboard",
      label: "Dashboard",
      icon: LayoutDashboard,
      active: pathname.startsWith("/dashboard"),
    },
    ...(isManager({ username: "", displayName, agentId: 0, role })
      ? [
          {
            href: "/canned",
            label: "Canned",
            icon: MessageSquareText,
            active: pathname.startsWith("/canned"),
          },
        ]
      : []),
  ];

  return (
    <aside className="flex h-full w-[72px] flex-col items-center bg-[#003366] py-4 text-white lg:w-[200px] lg:items-stretch lg:px-3">
      <div className="mb-6 flex justify-center px-2 lg:justify-start lg:px-2">
        <Image
          src="/ws-logo-white.png"
          alt="WaterScience"
          width={140}
          height={18}
          className="hidden h-4 w-auto lg:block"
          priority
        />
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-xs font-bold lg:hidden">
          WS
        </span>
      </div>
      <nav className="flex flex-1 flex-col gap-1">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              data-testid={`nav-${item.label.toLowerCase()}`}
              className={cn(
                "flex items-center justify-center gap-2.5 rounded-xl px-3 py-2.5 text-sm transition lg:justify-start",
                item.active
                  ? "bg-white/12 text-white shadow-sm"
                  : "text-white/65 hover:bg-white/8 hover:text-white"
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="hidden lg:inline">{item.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto flex flex-col items-center gap-2 border-t border-white/10 pt-3 lg:items-stretch">
        <div className="hidden min-w-0 px-1 lg:block">
          <p className="truncate text-sm font-medium" data-testid="user-name">
            {displayName}
          </p>
          <p className="truncate text-[11px] text-white/50" data-testid="user-role">
            {roleLabel(role)}
          </p>
        </div>
        <button
          type="button"
          onClick={logout}
          data-testid="logout"
          title="Sign out"
          className="flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-white/60 transition hover:bg-white/10 hover:text-white lg:justify-start"
        >
          <LogOut className="h-4 w-4" />
          <span className="hidden text-sm lg:inline">Sign out</span>
        </button>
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
        <Nav displayName={displayName} role={role} />
      </div>
      <div className="flex items-center justify-between bg-[#003366] px-3 py-2 text-white md:hidden">
        <Image
          src="/ws-logo-white.png"
          alt="WaterScience"
          width={120}
          height={16}
          className="h-4 w-auto"
        />
        <button type="button" onClick={() => setOpen((v) => !v)} aria-label="Menu">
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
          <div className="absolute left-0 top-0 h-full">
            <Nav
              displayName={displayName}
              role={role}
              onNavigate={() => setOpen(false)}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
