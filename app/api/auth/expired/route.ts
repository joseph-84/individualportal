import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";
import { externalOrigin } from "@/lib/origin";
import { getCurrentUser } from "@/lib/session";

/** Drops a session cookie that no longer maps to an active user, then shows the login page (see
 * requireUser in lib/guard.ts). A still-valid session is left alone, so linking here can't be
 * used to log someone out. */
export async function GET(req: NextRequest) {
  const res = NextResponse.redirect(new URL("/", externalOrigin(req.headers)));
  if (!(await getCurrentUser())) res.cookies.delete(SESSION_COOKIE);
  return res;
}
