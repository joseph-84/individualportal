"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/guard";
import { writeAudit } from "@/lib/audit";
import { GRANTABLE_PAGES } from "@/lib/permissions";

export interface UserFormState {
  error?: string;
}

/** Pre-registers an email. The account becomes usable when that Google account first logs in. */
export async function createMemberAction(_prev: UserFormState, formData: FormData): Promise<UserFormState> {
  const admin = await requireAdmin();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "올바른 이메일 주소를 입력하세요." };

  try {
    await prisma.user.create({ data: { email, name: email.split("@")[0], role: "member" } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { error: "이미 등록된 이메일입니다." };
    throw e;
  }
  await writeAudit(admin, "user.create", email);
  revalidatePath("/admin/users");
  return {};
}

export async function setMemberActiveAction(id: string, active: boolean) {
  const admin = await requireAdmin();
  const user = await prisma.user.update({ where: { id, role: "member" }, data: { active } });
  await writeAudit(admin, "user.toggle", user.email, { active });
  revalidatePath("/admin/users");
}

export async function setPagePermissionAction(id: string, page: string, level: number) {
  const admin = await requireAdmin();
  const grantable = GRANTABLE_PAGES.find((p) => p.key === page);
  if (!grantable || !Number.isInteger(level) || level < 0 || level > grantable.maxLevel) throw new Error("잘못된 권한입니다.");
  const user = await prisma.user.findUniqueOrThrow({ where: { id, role: "member" } });

  if (level === 0) {
    await prisma.pagePermission.deleteMany({ where: { userId: id, page } });
  } else {
    await prisma.pagePermission.upsert({
      where: { userId_page: { userId: id, page } },
      create: { userId: id, page, level },
      update: { level },
    });
  }
  await writeAudit(admin, "permission.save", user.email, { page, level });
  revalidatePath("/admin/users");
}

/** Only for registrations nobody has logged into (e.g. a mistyped email) -- a used account owns
 * data and audit history, so it can only be deactivated. */
export async function deleteUnusedMemberAction(id: string) {
  const admin = await requireAdmin();
  const user = await prisma.user.findUniqueOrThrow({ where: { id } });
  // The condition is part of the delete itself, so a first login happening right now wins.
  const deleted = await prisma.user.deleteMany({ where: { id, role: "member", googleSub: null } });
  if (deleted.count !== 1) throw new Error("이미 사용 중인 계정은 삭제할 수 없습니다.");
  await writeAudit(admin, "user.delete", user.email);
  revalidatePath("/admin/users");
}
