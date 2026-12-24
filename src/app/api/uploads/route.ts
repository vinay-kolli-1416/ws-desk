import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { getSession } from "@/lib/auth";

const MAX_BYTES = 8 * 1024 * 1024; // 8MB — demo-only local storage
const ALLOWED_MIME = /^(image\/(png|jpe?g|gif|webp)|application\/pdf|text\/plain)$/i;

function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "File too large (max 8MB in demo)" }, { status: 400 });
  }
  if (file.type && !ALLOWED_MIME.test(file.type)) {
    return NextResponse.json(
      { error: "Unsupported file type in demo (images, PDF, text only)" },
      { status: 400 }
    );
  }

  // Vercel's deployed bundle (process.cwd()/public) is read-only outside
  // /tmp — fall back to /tmp there and serve it back via /api/uploads/[name]
  // instead of Next's static /public handling.
  const onVercel = Boolean(process.env.VERCEL);
  const uploadsDir = onVercel
    ? path.join("/tmp", "uploads")
    : path.join(process.cwd(), "public", "uploads");
  fs.mkdirSync(uploadsDir, { recursive: true });

  const stored = `${Date.now()}-${safeName(file.name)}`;
  const buf = Buffer.from(await file.arrayBuffer());
  fs.writeFileSync(path.join(uploadsDir, stored), buf);

  return NextResponse.json({
    name: file.name,
    size: file.size,
    mime: file.type || undefined,
    url: onVercel ? `/api/uploads/${stored}` : `/uploads/${stored}`,
  });
}
