"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { verifyPassword, hashPassword, SESSION_COOKIE } from "@/lib/auth";
import { postLoginPath, startSession } from "@/lib/session";
import { requireAdmin, requireUser } from "@/lib/guard";
import { externalOrigin } from "@/lib/origin";
import { writeAudit } from "@/lib/audit";
import { buildLoginUrl, GOOGLE_LOGIN_CALLBACK_PATH, GOOGLE_LOGIN_COOKIE, loginCookieOptions, newLoginAttempt } from "@/lib/google-login";

export interface LoginState {
  error?: string;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 10;

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");

  if (!email || !password) {
    return { error: "이메일과 비밀번호를 입력하세요." };
  }

  const user = await prisma.user.findUnique({ where: { email } });
  // Google-only accounts have no password hash and can never log in here.
  if (!user || !user.active || !user.passwordHash) {
    return { error: "이메일 또는 비밀번호가 올바르지 않습니다." };
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    const mins = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
    return { error: `로그인 시도 횟수를 초과했습니다. ${mins}분 후 다시 시도하세요.` };
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    const failedCount = user.failedLoginCount + 1;
    const lockedUntil = failedCount >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000) : null;
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: failedCount, lockedUntil },
    });
    if (lockedUntil) {
      return { error: `로그인 시도 횟수를 초과했습니다. ${LOCKOUT_MINUTES}분 후 다시 시도하세요.` };
    }
    return { error: "이메일 또는 비밀번호가 올바르지 않습니다." };
  }

  await startSession(user);

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date(), failedLoginCount: 0, lockedUntil: null },
  });

  redirect(postLoginPath(String(formData.get("next") || "")));
}

export async function logoutAction() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  redirect("/");
}

export interface ChangePasswordState {
  error?: string;
  success?: boolean;
}

export async function changeOwnPasswordAction(_prev: ChangePasswordState, formData: FormData): Promise<ChangePasswordState> {
  const user = await requireUser();
  const current = String(formData.get("current") || "");
  const next = String(formData.get("next") || "");
  const confirm = String(formData.get("confirm") || "");

  if (next.length < 8) return { error: "새 비밀번호는 8자 이상이어야 합니다." };
  if (next !== confirm) return { error: "새 비밀번호 확인이 일치하지 않습니다." };

  const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  if (!dbUser.passwordHash) return { error: "Google 로그인 계정은 비밀번호가 없습니다." };
  const valid = await verifyPassword(current, dbUser.passwordHash);
  if (!valid) return { error: "현재 비밀번호가 올바르지 않습니다." };

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(next), tokenVersion: { increment: 1 } },
  });

  // tokenVersion bump invalidates the cookie we're currently using — issue a fresh one
  // so the user isn't immediately logged out by their own password change.
  const fresh = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  await startSession(fresh);

  return { success: true };
}

/** Starts attaching a Google account to the admin; app/api/auth/google/callback finishes it. Asks
 * for the password again, since a linked account is a lasting way into the admin account. */
export async function linkGoogleAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const user = await requireAdmin();
  const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  if (!passwordHash || !(await verifyPassword(String(formData.get("password") || ""), passwordHash))) return { error: "현재 비밀번호가 올바르지 않습니다." };

  const attempt = { ...newLoginAttempt(""), link: user.id };
  const url = buildLoginUrl(`${externalOrigin(await headers())}${GOOGLE_LOGIN_CALLBACK_PATH}`, attempt);
  if (!url) return { error: "Google 로그인이 아직 설정되지 않았습니다." };
  (await cookies()).set(GOOGLE_LOGIN_COOKIE, JSON.stringify(attempt), loginCookieOptions());
  redirect(url);
}

/** The admin keeps their password login, so this can't lock them out. */
export async function unlinkGoogleAction() {
  const user = await requireAdmin();
  await prisma.user.update({ where: { id: user.id }, data: { googleSub: null } });
  await writeAudit(user, "user.google_disconnect", user.email);
  revalidatePath("/account");
}

export async function logoutAllSessionsAction() {
  const user = await requireUser();
  await prisma.user.update({ where: { id: user.id }, data: { tokenVersion: { increment: 1 } } });
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  redirect("/");
}
