import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { externalOrigin } from "@/lib/origin";
import { writeAudit } from "@/lib/audit";
import { postLoginPath, startSession, toCurrentUser } from "@/lib/session";
import {
  fetchGoogleIdentity,
  parseLoginAttempt,
  GOOGLE_LOGIN_CALLBACK_PATH,
  GOOGLE_LOGIN_COOKIE,
  GOOGLE_LOGIN_COOKIE_PATH,
  type GoogleIdentity,
} from "@/lib/google-login";

/** Finds the member this Google account belongs to. The email is only used once, to claim a
 * pre-registered account that nobody has logged into yet; from then on only Google's immutable
 * `sub` counts. Admin accounts are never matched: they log in with a password. */
async function resolveMember(identity: GoogleIdentity) {
  const linked = await prisma.user.findUnique({ where: { googleSub: identity.sub } });
  if (linked) return linked.active && linked.role === "member" ? linked : null;
  if (!identity.emailVerified) return null;

  const claimed = await prisma.user.updateMany({
    where: { email: identity.email, role: "member", active: true, googleSub: null },
    data: { googleSub: identity.sub, ...(identity.name ? { name: identity.name } : {}) },
  });
  if (claimed.count !== 1) return null;
  const user = await prisma.user.findUniqueOrThrow({ where: { googleSub: identity.sub } });
  await writeAudit(toCurrentUser(user), "user.google_link", user.email);
  return user;
}

export async function GET(req: NextRequest) {
  const origin = externalOrigin(req.headers);
  const params = req.nextUrl.searchParams;
  const attempt = parseLoginAttempt(req.cookies.get(GOOGLE_LOGIN_COOKIE)?.value);

  const finish = (path: string) => {
    const res = NextResponse.redirect(new URL(path, origin));
    res.cookies.set(GOOGLE_LOGIN_COOKIE, "", { path: GOOGLE_LOGIN_COOKIE_PATH, maxAge: 0 });
    return res;
  };

  if (!attempt || params.get("state") !== attempt.state) return finish("/?error=invalid_request");
  if (params.get("error")) return finish("/?error=cancelled");
  const code = params.get("code");
  if (!code) return finish("/?error=invalid_request");

  let identity: GoogleIdentity;
  try {
    identity = await fetchGoogleIdentity(code, `${origin}${GOOGLE_LOGIN_CALLBACK_PATH}`, attempt);
  } catch (e) {
    console.error("[google-login]", e instanceof Error ? e.message : e);
    return finish("/?error=google_failed");
  }

  const user = await resolveMember(identity);
  if (!user) return finish("/?error=not_allowed");

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await startSession(user);
  return finish(postLoginPath(attempt.next));
}
