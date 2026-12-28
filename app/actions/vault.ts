"use server";

import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/guard";
import { writeAudit } from "@/lib/audit";
import type { WrappedVault } from "@/lib/vault-crypto";

const isBase64 = (v: unknown): v is string => typeof v === "string" && v.length <= 400 && /^[A-Za-z0-9+/]+={0,2}$/.test(v);
const validPassphraseWrap = (v: Omit<WrappedVault, "recoveryWrapped">) =>
  isBase64(v?.salt) && isBase64(v?.passphraseWrapped) && Number.isInteger(v?.iterations) && v.iterations >= 100_000 && v.iterations <= 10_000_000;

/** Only wrapped keys pass through here; the passphrase never leaves the browser. */
export async function getVaultAction(): Promise<WrappedVault | null> {
  const user = await requireUser();
  return prisma.vault.findUnique({
    where: { userId: user.id },
    select: { salt: true, iterations: true, passphraseWrapped: true, recoveryWrapped: true },
  });
}

export async function createVaultAction(vault: WrappedVault): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!validPassphraseWrap(vault) || !isBase64(vault.recoveryWrapped)) throw new Error("잘못된 요청입니다.");
  // createMany + skipDuplicates: never replace an existing vault, that would orphan its items.
  const { salt, iterations, passphraseWrapped, recoveryWrapped } = vault;
  const res = await prisma.vault.createMany({ data: [{ userId: user.id, salt, iterations, passphraseWrapped, recoveryWrapped }], skipDuplicates: true });
  if (res.count !== 1) return { error: "이미 암호문구가 설정되어 있습니다. 새로고침 후 다시 시도하세요." };
  await writeAudit(user, "vault.create", "Private 암호문구");
  return {};
}

export async function updateVaultPassphraseAction(next: Omit<WrappedVault, "recoveryWrapped">) {
  const user = await requireUser();
  if (!validPassphraseWrap(next)) throw new Error("잘못된 요청입니다.");
  const { salt, iterations, passphraseWrapped } = next;
  await prisma.vault.update({ where: { userId: user.id }, data: { salt, iterations, passphraseWrapped } });
  await writeAudit(user, "vault.change", "Private 암호문구");
}
