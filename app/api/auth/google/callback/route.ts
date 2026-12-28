import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { externalOrigin } from "@/lib/origin";
import { writeAudit } from "@/lib/audit";
import { getCurrentUser, postLoginPath, startSession, toCurrentUser } from "@/lib/session";
import {
  exchangeCode,
  parseLoginAttempt,
  GOOGLE_LOGIN_CALLBACK_PATH,
  GOOGLE_LOGIN_COOKIE,
  GOOGLE_LOGIN_COOKIE_PATH,
  type GoogleIdentity,
} from "@/lib/google-login";

/** Finds the user this Google account belongs to. The email is only used once, to claim a
 * pre-registered member account that nobody has logged into yet; from then on only Google's
 * immutable `sub` counts. Admin accounts are never claimed by email: the admin attaches a Google
 * account from /account while logged in (see linkAdmin). */
async function resolveUser(identity: GoogleIdentity) {
  const linked = await prisma.user.findUnique({ where: { googleSub: identity.sub } });
  if (linked) return linked.active ? linked : null;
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

/** Second half of linkGoogleAction. Returns where to send the browser. */
async function linkAdmin(adminId: string, identity: GoogleIdentity): Promise<string> {
  const current = await getCurrentUser();
  if (current?.id !== adminId || current.role !== "admin") return "/?error=invalid_request";
  const owner = await prisma.user.findUnique({ where: { googleSub: identity.sub }, select: { id: true } });
  if (owner && owner.id !== adminId) return "/account?google=in_use";
  await prisma.user.update({ where: { id: adminId }, data: { googleSub: identity.sub } });
  await writeAudit(current, "user.google_connect", current.email);
  return "/account?google=linked";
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
  if (params.get("error")) return finish(attempt.link ? "/account?google=failed" : "/?error=cancelled");
  const code = params.get("code");
  if (!code) return finish("/?error=invalid_request");

  let identity: GoogleIdentity;
  try {
    ({ identity } = await exchangeCode(code, `${origin}${GOOGLE_LOGIN_CALLBACK_PATH}`, attempt));
  } catch (e) {
    console.error("[google-login]", e instanceof Error ? e.message : e);
    return finish(attempt.link ? "/account?google=failed" : "/?error=google_failed");
  }
  if (attempt.link) return finish(await linkAdmin(attempt.link, identity));

  const user = await resolveUser(identity);
  if (!user) return finish("/?error=not_allowed");

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await startSession(user);
  return finish(postLoginPath(attempt.next));
}
