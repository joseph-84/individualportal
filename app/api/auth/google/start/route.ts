import { NextResponse, type NextRequest } from "next/server";
import { externalOrigin } from "@/lib/origin";
import { buildLoginUrl, newLoginAttempt, GOOGLE_LOGIN_CALLBACK_PATH, GOOGLE_LOGIN_COOKIE, GOOGLE_LOGIN_COOKIE_PATH } from "@/lib/google-login";

export async function GET(req: NextRequest) {
  const origin = externalOrigin(req.headers);
  const attempt = newLoginAttempt(req.nextUrl.searchParams.get("next") || "");
  const url = buildLoginUrl(`${origin}${GOOGLE_LOGIN_CALLBACK_PATH}`, attempt);
  if (!url) return NextResponse.redirect(new URL("/?error=not_configured", origin));

  const res = NextResponse.redirect(url);
  res.cookies.set(GOOGLE_LOGIN_COOKIE, JSON.stringify(attempt), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600,
    path: GOOGLE_LOGIN_COOKIE_PATH,
  });
  return res;
}
