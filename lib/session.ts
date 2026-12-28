import "server-only";
import { cookies } from "next/headers";
import type { PagePermission, User } from "@prisma/client";
import { prisma } from "./prisma";
import { SESSION_COOKIE, SESSION_MAX_AGE, createSessionToken, verifySessionToken } from "./auth";
import type { Principal } from "./permissions";

export interface CurrentUser extends Principal {
  id: string;
  email: string;
  name: string;
  active: boolean;
}

export function toCurrentUser(user: User & { pagePermissions?: PagePermission[] }): CurrentUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    active: user.active,
    role: user.role === "admin" ? "admin" : "member",
    permissions: Object.fromEntries((user.pagePermissions ?? []).map((p) => [p.page, p.level])),
  };
}

/** Reads the user and their permissions from the DB on every request, so deactivating a user or
 * changing a permission takes effect immediately. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const payload = await verifySessionToken(token);
  if (!payload) return null;

  const user = await prisma.user.findUnique({ where: { id: payload.sub }, include: { pagePermissions: true } });
  if (!user || !user.active) return null;
  if (user.tokenVersion !== payload.tv) return null; // invalidated by password change / "다른 기기 모두 로그아웃"

  return toCurrentUser(user);
}

export async function startSession(user: { id: string; tokenVersion: number }): Promise<void> {
  const token = await createSessionToken({ sub: user.id, tv: user.tokenVersion });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

/** Only honor `next` when it's the MCP OAuth consent page redirecting to the login screen (see
 * app/oauth/authorize/page.tsx) -- restricting to this one prefix keeps it from being usable as
 * an open redirect. */
export function postLoginPath(next: string): string {
  return next.startsWith("/oauth/authorize?") ? next : "/dashboard";
}
