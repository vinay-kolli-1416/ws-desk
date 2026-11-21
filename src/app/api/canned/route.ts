import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  listCanned,
  upsertCanned,
  deleteCanned,
} from "@/lib/store";
import { isManager } from "@/lib/roles";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({
    items: listCanned(),
    canManage: isManager(session),
    demoMode: true,
  });
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isManager(session)) {
    return NextResponse.json({ error: "Managers only" }, { status: 403 });
  }
  const body = await req.json();
  const source = String(body.source || "").replace(/^\//, "").trim();
  const substitution = String(body.substitution || "").trim();
  if (!source || !substitution) {
    return NextResponse.json(
      { error: "source and substitution required" },
      { status: 400 }
    );
  }
  const item = upsertCanned({
    id: body.id ? Number(body.id) : undefined,
    source,
    substitution,
    description: body.description || false,
    is_shared: true,
  });
  return NextResponse.json({ item, demoMode: true, notice: "Canned response saved." });
}

export async function DELETE(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isManager(session)) {
    return NextResponse.json({ error: "Managers only" }, { status: 403 });
  }
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id") || (await req.json().catch(() => ({}))).id);
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }
  deleteCanned(id);
  return NextResponse.json({ ok: true, demoMode: true, notice: "Canned response deleted." });
}
