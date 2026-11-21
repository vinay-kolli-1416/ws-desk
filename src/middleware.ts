import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";

const COOKIE = "ws_helpdesk_session";

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isPublic =
    pathname === "/login" ||
    pathname.startsWith("/api/auth/login") ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/ws-logo");

  const token = req.cookies.get(COOKIE)?.value;
  let ok = false;
  if (token) {
    try {
      const secret = new TextEncoder().encode(
        process.env.AUTH_SECRET || "dev-only-change-me"
      );
      await jwtVerify(token, secret);
      ok = true;
    } catch {
      ok = false;
    }
  }

  if (!ok && !isPublic && !pathname.startsWith("/api/auth")) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (ok && (pathname === "/login" || pathname === "/" || pathname === "/inbox")) {
    const url = req.nextUrl.clone();
    url.pathname = "/tickets";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.png).*)"],
};
