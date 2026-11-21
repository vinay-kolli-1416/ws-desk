import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { agentsBoard, setAvailability } from "@/lib/console";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ ...agentsBoard(session), demoMode: true });
}

export async function PATCH(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json();
  const userId = Number(body.user_id ?? session.agentId);
  const isActive = Boolean(body.is_active);
  try {
    const result = setAvailability(userId, isActive, session);
    return NextResponse.json({
      ...result,
      board: agentsBoard(session),
      demoMode: true,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed" },
      { status: 400 }
    );
  }
}
