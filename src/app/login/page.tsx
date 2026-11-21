"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("helpdesk");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        setError("Invalid username or password");
        setLoading(false);
        return;
      }
      router.replace("/inbox");
      router.refresh();
    } catch {
      setError("Could not sign in");
      setLoading(false);
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#001a33]">
      <div
        className="pointer-events-none absolute inset-0 opacity-80"
        style={{
          background:
            "radial-gradient(ellipse 80% 60% at 20% 20%, #004E91 0%, transparent 55%), radial-gradient(ellipse 70% 50% at 90% 80%, #003366 0%, transparent 50%), linear-gradient(160deg, #001528 0%, #003366 45%, #001a33 100%)",
        }}
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M0 30c10-8 20-8 30 0s20 8 30 0' fill='none' stroke='%23ffffff' stroke-width='1'/%3E%3C/svg%3E\")",
        }}
      />

      <div className="relative z-10 flex min-h-screen flex-col items-center justify-center px-4">
        <div className="animate-fade-up mb-10">
          <Image
            src="/ws-logo-white.png"
            alt="WaterScience"
            width={280}
            height={34}
            priority
            className="h-9 w-auto"
          />
        </div>

        <form
          onSubmit={onSubmit}
          className="animate-fade-up w-full max-w-[380px] rounded-2xl border border-white/10 bg-white/95 p-8 shadow-soft backdrop-blur"
          style={{ animationDelay: "60ms" }}
        >
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ws-deep">
            Helpdesk
          </h1>
          <p className="mt-1 text-sm text-ws-muted">
            Customer Care agent workspace — Bengaluru
          </p>

          <label className="mt-6 block text-xs font-medium uppercase tracking-wide text-ws-muted">
            Username
            <input
              className="mt-1.5 w-full rounded-lg border border-ws-border bg-white px-3 py-2.5 text-sm outline-none ring-ws-blue/30 focus:ring-2"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              data-testid="login-username"
            />
          </label>

          <label className="mt-4 block text-xs font-medium uppercase tracking-wide text-ws-muted">
            Password
            <input
              type="password"
              className="mt-1.5 w-full rounded-lg border border-ws-border bg-white px-3 py-2.5 text-sm outline-none ring-ws-blue/30 focus:ring-2"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              data-testid="login-password"
            />
          </label>

          {error ? (
            <p className="mt-3 text-sm text-ws-red" data-testid="login-error">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={loading}
            data-testid="login-submit"
            className="mt-6 w-full rounded-lg bg-ws-blue px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-ws-mid disabled:opacity-60"
          >
            {loading ? "Signing in…" : "Sign in"}
          </button>

          <p className="mt-4 text-center text-xs text-ws-muted">
            Demo logins: helpdesk (lead) · prasad (manager) · satya · sairam ·
            pavithra · john · koushik — nothing is sent to Odoo
          </p>
        </form>
      </div>
    </div>
  );
}
