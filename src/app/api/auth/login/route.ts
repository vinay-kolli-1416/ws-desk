import { NextResponse } from "next/server";
import { createSession, expectedPassword } from "@/lib/auth";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const username = String(body.username || "");
  const password = String(body.password || "");
  if (username !== "helpdesk" || !password || password !== expectedPassword()) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }
  await createSession({
    username: "helpdesk",
    displayName: "Satya",
    agentId: 166, // Satya Jayanth Chilla in Odoo snapshot
  });
  return NextResponse.json({ ok: true, user: { displayName: "Satya" } });
}
