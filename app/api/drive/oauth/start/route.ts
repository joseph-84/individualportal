import { NextResponse, type NextRequest } from "next/server";
import { pageAccess } from "@/lib/guard";
import { externalOrigin } from "@/lib/origin";
import { buildLoginUrl, newLoginAttempt } from "@/lib/google-login";
import { DRIVE_CALLBACK_PATH, DRIVE_OAUTH_COOKIE, DRIVE_OAUTH_COOKIE_PATH, DRIVE_SCOPE } from "@/lib/google-drive";

export async function GET(req: NextRequest) {
  const { user } = await pageAccess("drive");
  const origin = externalOrigin(req.headers);

  // `next` pins the attempt to the portal user who started it.
  const attempt = newLoginAttempt(user.id);
  const url = buildLoginUrl(`${origin}${DRIVE_CALLBACK_PATH}`, attempt, {
    scope: `openid email ${DRIVE_SCOPE}`,
    access_type: "offline",
    prompt: "consent select_account",
  });
  if (!url) return NextResponse.redirect(new URL(`/drive?error=${encodeURIComponent("GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET이 설정되어 있지 않습니다.")}`, origin));

  const res = NextResponse.redirect(url);
  res.cookies.set(DRIVE_OAUTH_COOKIE, JSON.stringify(attempt), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600,
    path: DRIVE_OAUTH_COOKIE_PATH,
  });
  return res;
}
