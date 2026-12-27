import "server-only";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { getCurrentUser, type CurrentUser } from "./session";
import { accessLevel, landingPath } from "./permissions";
import type { PageKey } from "./types";

/** Login check only. Anything that belongs to a page must use one of the page-aware guards. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  // Not "/" directly: proxy.ts only checks the JWT signature, so a signed-but-invalidated cookie
  // (deactivated user, bumped tokenVersion) would be bounced / -> /dashboard -> / forever. This
  // route drops the dead cookie first.
  if (!user) redirect("/api/auth/expired");
  return user;
}

/** For server actions: throws when the user lacks `minLevel` on `page`. */
export async function requirePerm(page: PageKey, minLevel: 1 | 2): Promise<CurrentUser> {
  const user = await requireUser();
  if (accessLevel(user, page) < minLevel) throw new Error("권한이 없습니다.");
  return user;
}

/** For server actions reserved for the admin account. */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "admin") throw new Error("관리자만 사용할 수 있습니다.");
  return user;
}

/** For pages: sends users without read access to a page they can open. */
export async function pageAccess(page: PageKey): Promise<{ user: CurrentUser; level: 1 | 2 }> {
  const user = await requireUser();
  const level = accessLevel(user, page);
  if (level === 0) redirect(landingPath(user));
  return { user, level };
}

/** For API route handlers: never redirects, returns a 401/403 response instead. */
export async function apiRequirePerm(
  page: PageKey,
  minLevel: 1 | 2
): Promise<{ user: CurrentUser } | { error: NextResponse }> {
  const user = await getCurrentUser();
  if (!user) return { error: NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 }) };
  if (accessLevel(user, page) < minLevel) return { error: NextResponse.json({ error: "권한이 없습니다." }, { status: 403 }) };
  return { user };
}
