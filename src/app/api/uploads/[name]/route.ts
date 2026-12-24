import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { getSession } from "@/lib/auth";

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
};

/** Serves demo uploads from /tmp on Vercel, where Next's static /public
 * handling can't reach them (that part of the bundle is read-only). Local
 * dev never calls this — those files are under public/uploads instead. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { name } = await params;
  if (!/^[a-zA-Z0-9._-]+$/.test(name)) {
    return NextResponse.json({ error: "Bad name" }, { status: 400 });
  }
  const filePath = path.join("/tmp", "uploads", name);
  let buf: Buffer;
  try {
    buf = fs.readFileSync(filePath);
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const ext = path.extname(name).toLowerCase();
  const mime = MIME_BY_EXT[ext] || "application/octet-stream";
  return new NextResponse(new Uint8Array(buf), {
    headers: { "Content-Type": mime, "Cache-Control": "private, max-age=3600" },
  });
}
