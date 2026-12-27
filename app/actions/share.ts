"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePerm } from "@/lib/guard";
import { generateShareToken, type ShareScope, type SharePermission } from "@/lib/share";
import { privateOwnerOf } from "@/lib/private-files";
import { writeAudit } from "@/lib/audit";

export async function listShareLinksAction(relPath: string) {
  // Level 2: the result contains the link tokens themselves, which may grant write access.
  await requirePerm("files", 2);
  return prisma.shareLink.findMany({ where: { relPath, revoked: false }, orderBy: { createdAt: "desc" } });
}

export interface CreateShareState {
  error?: string;
  token?: string;
}

export async function createShareLinkAction(
  relPath: string,
  scope: ShareScope,
  email?: string,
  permission: SharePermission = "read",
  expiresInDays?: number | null
): Promise<CreateShareState> {
  const user = await requirePerm("files", 2);
  if (scope !== "email_otp" && scope !== "public") return { error: "잘못된 공개 범위입니다." };
  if (scope === "email_otp") {
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "올바른 이메일 주소를 입력하세요." };
  }
  if (permission !== "read" && permission !== "write") return { error: "잘못된 권한입니다." };
  if (expiresInDays != null && (!Number.isFinite(expiresInDays) || expiresInDays <= 0)) {
    return { error: "잘못된 만료 기간입니다." };
  }

  if (await privateOwnerOf(relPath)) return { error: "비공개 문서는 공유할 수 없습니다." };

  const token = generateShareToken();
  const expiresAt = expiresInDays ? new Date(Date.now() + expiresInDays * 86_400_000) : null;
  await prisma.shareLink.create({
    data: { token, relPath, scope, email: scope === "email_otp" ? email : null, permission, expiresAt, createdById: user.id },
  });
  await writeAudit(user, "file.share", relPath, { scope, email: scope === "email_otp" ? email : undefined, permission, expiresAt });
  revalidatePath("/files");
  return { token };
}

export async function revokeShareLinkAction(id: string) {
  const user = await requirePerm("files", 2);
  const link = await prisma.shareLink.update({ where: { id }, data: { revoked: true } });
  await writeAudit(user, "file.unshare", link.relPath);
  revalidatePath("/files");
}
