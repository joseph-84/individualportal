"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePerm } from "@/lib/guard";
import { writeAudit } from "@/lib/audit";
import { nextFavoriteOrder } from "@/lib/favorites";
import { assertPrivateBlob, normalizeUrl, readPrivateField, PRIVATE_TITLE } from "@/lib/private-item";

export interface FavoriteFormState {
  error?: string;
}

/** Column values for a submitted form. A Private item keeps only placeholders in the readable
 * columns, whatever else the request contained. */
function favoriteData(formData: FormData, currentlyPrivate: boolean): { error: string } | { data: { title: string; url: string; folder: string; privateData: string | null } } {
  const privateData = readPrivateField(formData, currentlyPrivate);
  if (privateData) return { data: { title: PRIVATE_TITLE, url: "", folder: "", privateData } };
  const title = String(formData.get("title") || "").trim();
  const urlRaw = String(formData.get("url") || "").trim();
  if (!title) return { error: "제목을 입력하세요." };
  if (!urlRaw) return { error: "URL을 입력하세요." };
  return { data: { title, url: normalizeUrl(urlRaw), folder: String(formData.get("folder") || "").trim(), privateData } };
}

// Audit entries record only the id: favorites are private to their owner, the audit log is not.
export async function createFavoriteAction(_prev: FavoriteFormState, formData: FormData): Promise<FavoriteFormState> {
  const user = await requirePerm("favorites", 2);
  const parsed = favoriteData(formData, false);
  if ("error" in parsed) return parsed;

  const order = await nextFavoriteOrder(user.id);
  const favorite = await prisma.favorite.create({ data: { ...parsed.data, order, ownerId: user.id } });
  await writeAudit(user, "favorite.create", favorite.id);
  revalidatePath("/favorites");
  return {};
}

export async function editFavoriteAction(_prev: FavoriteFormState, formData: FormData): Promise<FavoriteFormState> {
  const user = await requirePerm("favorites", 2);
  const id = String(formData.get("id") || "");
  const existing = await prisma.favorite.findUniqueOrThrow({ where: { id, ownerId: user.id } });
  const parsed = favoriteData(formData, existing.privateData !== null);
  if ("error" in parsed) return parsed;

  await prisma.favorite.update({ where: { id, ownerId: user.id }, data: parsed.data });
  await writeAudit(user, "favorite.update", id);
  revalidatePath("/favorites");
  return {};
}

export async function deleteFavoriteAction(id: string) {
  const user = await requirePerm("favorites", 2);
  await prisma.favorite.delete({ where: { id, ownerId: user.id } });
  await writeAudit(user, "favorite.delete", id);
  revalidatePath("/favorites");
}

/** Drag-and-drop reposition, mirroring Todo's moveTodoAction: `folder` may be the item's
 * current folder (pure reorder) or a different one (moves it there too), positioned between
 * the two given order values (midpoint scheme; either may be omitted at the start/end). A
 * Private item's folder is inside its ciphertext, so the browser sends that re-encrypted as
 * `privateData` and an empty `folder`. */
export async function moveFavoriteAction(id: string, folder: string, beforeOrder: number | null, afterOrder: number | null, privateData?: string) {
  const user = await requirePerm("favorites", 2);
  let newOrder: number;
  if (beforeOrder !== null && afterOrder !== null) newOrder = (beforeOrder + afterOrder) / 2;
  else if (beforeOrder !== null) newOrder = beforeOrder + 1000;
  else if (afterOrder !== null) newOrder = afterOrder - 1000;
  else newOrder = 1000;
  // The privateData condition makes a plaintext folder update on a Private item fail.
  await prisma.favorite.update(
    privateData === undefined
      ? { where: { id, ownerId: user.id, privateData: null }, data: { folder, order: newOrder } }
      : { where: { id, ownerId: user.id, privateData: { not: null } }, data: { privateData: assertPrivateBlob(privateData), order: newOrder } }
  );
  revalidatePath("/favorites");
}
