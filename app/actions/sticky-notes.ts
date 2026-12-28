"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePerm } from "@/lib/guard";
import { writeAudit } from "@/lib/audit";
import { assertPrivateBlob, PRIVATE_TITLE } from "@/lib/private-item";
import { nextStickySpot, nextStickyNoteZ } from "@/lib/sticky-notes";

// Audit entries record only the id: notes are private to their owner, the audit log is not.
export async function createStickyNoteAction() {
  const user = await requirePerm("notes", 2);
  const { x, y, color } = await nextStickySpot(user.id);
  const z = await nextStickyNoteZ(user.id);
  const note = await prisma.stickyNote.create({ data: { x, y, z, color, ownerId: user.id } });
  await writeAudit(user, "note.create", note.id);
  revalidatePath("/notes");
  return note;
}

export async function updateStickyNoteContentAction(id: string, content: string) {
  const user = await requirePerm("notes", 2);
  await prisma.stickyNote.update({ where: { id, ownerId: user.id, privateData: null }, data: { content } });
  revalidatePath("/notes");
}

export async function setStickyNoteColorAction(id: string, color: string) {
  const user = await requirePerm("notes", 2);
  await prisma.stickyNote.update({ where: { id, ownerId: user.id }, data: { color } });
  revalidatePath("/notes");
}

export async function updateStickyNoteTitleAction(id: string, title: string) {
  const user = await requirePerm("notes", 2);
  await prisma.stickyNote.update({ where: { id, ownerId: user.id, privateData: null }, data: { title } });
  revalidatePath("/notes");
}

/** Makes a note Private, or saves an edit to one: title and content travel only as ciphertext. */
export async function saveStickyNotePrivateAction(id: string, privateData: string) {
  const user = await requirePerm("notes", 2);
  await prisma.stickyNote.update({
    where: { id, ownerId: user.id },
    data: { privateData: assertPrivateBlob(privateData), title: PRIVATE_TITLE, content: "" },
  });
  revalidatePath("/notes");
}

/** Turns a Private note back into a normal one with the text the browser decrypted. */
export async function makeStickyNotePublicAction(id: string, title: string, content: string) {
  const user = await requirePerm("notes", 2);
  await prisma.stickyNote.update({ where: { id, ownerId: user.id }, data: { privateData: null, title, content } });
  revalidatePath("/notes");
}

/** Resize-handle drag end: persists the dropped width/height (already clamped client-side). */
export async function resizeStickyNoteAction(id: string, width: number, height: number) {
  const user = await requirePerm("notes", 2);
  await prisma.stickyNote.update({ where: { id, ownerId: user.id }, data: { width, height } });
  revalidatePath("/notes");
}

export async function setStickyNoteCollapsedAction(id: string, collapsed: boolean) {
  const user = await requirePerm("notes", 2);
  await prisma.stickyNote.update({ where: { id, ownerId: user.id }, data: { collapsed } });
  revalidatePath("/notes");
}

/** Drag end: persists the dropped position and bumps the note to the front of the overlap
 * stack, the same "picking it up brings it to the top" behavior as a real sticky note. */
export async function moveStickyNoteAction(id: string, x: number, y: number) {
  const user = await requirePerm("notes", 2);
  const z = await nextStickyNoteZ(user.id);
  await prisma.stickyNote.update({ where: { id, ownerId: user.id }, data: { x, y, z } });
  revalidatePath("/notes");
}

export async function deleteStickyNoteAction(id: string) {
  const user = await requirePerm("notes", 2);
  await prisma.stickyNote.delete({ where: { id, ownerId: user.id } });
  await writeAudit(user, "note.delete", id);
  revalidatePath("/notes");
}
