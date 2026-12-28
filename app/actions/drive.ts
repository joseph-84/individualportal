"use server";

import { revalidatePath } from "next/cache";
import { requirePerm } from "@/lib/guard";
import { writeAudit } from "@/lib/audit";
import { addDriveRoot, browseDriveFolders, DriveError, orderDriveRoots, removeDriveAccount, removeDriveRoot, renameDriveRoot } from "@/lib/google-drive";

/** The account and root lists are the user's own view settings, so read access is enough. */

export async function browseDriveFoldersAction(accountId: string, parentId?: string): Promise<{ folders?: { id: string; name: string }[]; error?: string }> {
  const user = await requirePerm("drive", 1);
  try {
    return { folders: await browseDriveFolders(user.id, accountId, parentId) };
  } catch (e) {
    if (e instanceof DriveError) return { error: e.message };
    throw e;
  }
}

export async function addDriveRootAction(accountId: string, folder: string, name?: string): Promise<{ error?: string }> {
  const user = await requirePerm("drive", 1);
  try {
    await addDriveRoot(user.id, accountId, folder, name);
  } catch (e) {
    if (e instanceof DriveError) return { error: e.message };
    throw e;
  }
  revalidatePath("/drive");
  return {};
}

export async function renameDriveRootAction(id: string, name: string): Promise<void> {
  const user = await requirePerm("drive", 1);
  await renameDriveRoot(user.id, id, name);
  revalidatePath("/drive");
}

export async function orderDriveRootsAction(ids: string[]): Promise<void> {
  const user = await requirePerm("drive", 1);
  await orderDriveRoots(user.id, ids);
  revalidatePath("/drive");
}

export async function removeDriveRootAction(id: string): Promise<void> {
  const user = await requirePerm("drive", 1);
  await removeDriveRoot(user.id, id);
  revalidatePath("/drive");
}

export async function disconnectDriveAccountAction(accountId: string): Promise<void> {
  const user = await requirePerm("drive", 1);
  await removeDriveAccount(user.id, accountId);
  await writeAudit(user, "drive.disconnect", "google_drive");
  revalidatePath("/drive");
}
