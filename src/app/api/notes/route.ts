import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  getAgentNotes,
  addAgentNote,
  updateAgentNote,
  deleteAgentNote,
} from "@/lib/store";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ notes: getAgentNotes(session.agentId) });
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const text = String(body.text || "").trim();
  if (!text) {
    return NextResponse.json({ error: "Note text required" }, { status: 400 });
  }
  const notes = addAgentNote(session.agentId, text.slice(0, 500));
  return NextResponse.json({ notes });
}

export async function PATCH(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const id = Number(body.id);
  if (!id) {
    return NextResponse.json({ error: "Note id required" }, { status: 400 });
  }
  const patch: { text?: string; done?: boolean } = {};
  if (typeof body.done === "boolean") patch.done = body.done;
  if (typeof body.text === "string") patch.text = body.text.trim().slice(0, 500);
  const notes = updateAgentNote(session.agentId, id, patch);
  return NextResponse.json({ notes });
}

export async function DELETE(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const id = Number(body.id);
  if (!id) {
    return NextResponse.json({ error: "Note id required" }, { status: 400 });
  }
  const notes = deleteAgentNote(session.agentId, id);
  return NextResponse.json({ notes });
}
