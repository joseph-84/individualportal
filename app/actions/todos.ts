"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePerm } from "@/lib/guard";
import { isTodoStatus, nextCompletedAt, cascadeParentCompletion } from "@/lib/todo-status";
import { assertPrivateBlob, readPrivateField, PRIVATE_TITLE } from "@/lib/private-item";
import { isEmptyRichText, toggleTaskItemChecked } from "@/lib/rich-text";

function descriptionField(formData: FormData): string | null {
  const raw = String(formData.get("description") || "");
  return isEmptyRichText(raw) ? null : raw;
}

/** Text columns for a submitted form, or null when the title is missing. A Private item keeps
 * only placeholders in the readable columns, whatever else the request contained. */
function textFields(formData: FormData, currentlyPrivate: boolean) {
  const privateData = readPrivateField(formData, currentlyPrivate);
  if (privateData) return { title: PRIVATE_TITLE, description: null, project: null, tag: null, repeat: null, privateData };
  const title = String(formData.get("title") || "").trim();
  if (!title) return null;
  return {
    title,
    description: descriptionField(formData),
    project: String(formData.get("project") || "") || null,
    tag: String(formData.get("tag") || "업무"),
    repeat: String(formData.get("repeat") || "") || null,
    privateData,
  };
}

async function nextOrder(ownerId: string, parentId: string | null): Promise<number> {
  const last = await prisma.todo.findFirst({ where: { ownerId, parentId }, orderBy: { order: "desc" } });
  return (last?.order ?? 0) + 1000;
}

/** Quick checkbox toggle: flips between "done" and "todo" (used by the dashboard's compact
 * todo checkbox). The list/Kanban views use TodoStatusToggle + updateTodoStatusAction for the
 * full 3-state cycle instead. */
export async function toggleTodoAction(id: string) {
  const user = await requirePerm("todos", 2);
  const todo = await prisma.todo.findUniqueOrThrow({ where: { id, ownerId: user.id } });
  const status = todo.status === "done" ? "todo" : "done";
  await prisma.todo.update({ where: { id, ownerId: user.id }, data: { status, completedAt: nextCompletedAt(status, todo.status, todo.completedAt) } });
  await cascadeParentCompletion(id);
  revalidatePath("/dashboard");
  revalidatePath("/todos");
}

/** Toggles the Nth task-item checkbox (0-indexed, in document order) within a todo's
 * description -- lets the list/Kanban read-only render check items off without opening the
 * full editor. No-op if the description has no task item at that index. */
export async function toggleDescriptionCheckboxAction(id: string, checkboxIndex: number) {
  const user = await requirePerm("todos", 2);
  const todo = await prisma.todo.findUniqueOrThrow({ where: { id, ownerId: user.id } });
  if (!todo.description) return;
  const updated = toggleTaskItemChecked(todo.description, checkboxIndex);
  if (updated === todo.description) return;
  await prisma.todo.update({ where: { id, ownerId: user.id }, data: { description: updated } });
  revalidatePath("/todos");
  revalidatePath("/dashboard");
}

/** Saves an edit made inside a Private todo without opening its form (checkbox toggles). */
export async function updateTodoPrivateDataAction(id: string, privateData: string) {
  const user = await requirePerm("todos", 2);
  await prisma.todo.update({ where: { id, ownerId: user.id, privateData: { not: null } }, data: { privateData: assertPrivateBlob(privateData) } });
  revalidatePath("/todos");
  revalidatePath("/dashboard");
}

export async function createTodoAction(formData: FormData) {
  const user = await requirePerm("todos", 2);
  const text = textFields(formData, false);
  if (!text) return;
  const dueRaw = String(formData.get("dueAt") || "");
  const parentId = String(formData.get("parentId") || "") || null;
  const statusRaw = String(formData.get("status") || "todo");
  if (parentId) await prisma.todo.findUniqueOrThrow({ where: { id: parentId, ownerId: user.id } });
  const order = await nextOrder(user.id, parentId);
  const status = isTodoStatus(statusRaw) ? statusRaw : "todo";
  await prisma.todo.create({
    data: {
      ...text,
      dueAt: dueRaw ? new Date(`${dueRaw}T09:00:00`) : null,
      status,
      completedAt: status === "done" ? new Date() : null,
      order,
      parentId,
      ownerId: user.id,
    },
  });
  revalidatePath("/todos");
  revalidatePath("/dashboard");
}

export interface EditTodoState {
  error?: string;
}

export async function editTodoAction(_prev: EditTodoState, formData: FormData): Promise<EditTodoState> {
  const user = await requirePerm("todos", 2);
  const id = String(formData.get("id") || "");
  const existing = await prisma.todo.findUniqueOrThrow({ where: { id, ownerId: user.id } });
  const text = textFields(formData, existing.privateData !== null);
  if (!text) return { error: "제목을 입력하세요." };
  const dueRaw = String(formData.get("dueAt") || "");
  const statusRaw = String(formData.get("status") || "todo");
  const status = isTodoStatus(statusRaw) ? statusRaw : "todo";

  const completedAt = nextCompletedAt(status, existing.status, existing.completedAt);

  await prisma.todo.update({
    where: { id, ownerId: user.id },
    data: {
      ...text,
      dueAt: dueRaw ? new Date(`${dueRaw}T09:00:00`) : null,
      status,
      completedAt,
    },
  });
  await cascadeParentCompletion(id);
  revalidatePath("/todos");
  revalidatePath("/dashboard");
  return {};
}

/** Drag-and-drop reorder within the same sibling group (same parentId), status unchanged.
 * `beforeOrder`/`afterOrder` are the order values of the two rows the item was dropped
 * between (either may be omitted at the start/end of the list); the new order is the midpoint. */
export async function reorderTodoAction(id: string, beforeOrder: number | null, afterOrder: number | null) {
  const user = await requirePerm("todos", 2);
  let newOrder: number;
  if (beforeOrder !== null && afterOrder !== null) newOrder = (beforeOrder + afterOrder) / 2;
  else if (beforeOrder !== null) newOrder = beforeOrder + 1000;
  else if (afterOrder !== null) newOrder = afterOrder - 1000;
  else newOrder = 1000;
  await prisma.todo.update({ where: { id, ownerId: user.id }, data: { order: newOrder } });
  revalidatePath("/todos");
  revalidatePath("/dashboard");
}

/** Sets the exact status (e.g. from an edit form dropdown), without touching order. */
export async function updateTodoStatusAction(id: string, status: string) {
  const user = await requirePerm("todos", 2);
  if (!isTodoStatus(status)) return;
  const existing = await prisma.todo.findUniqueOrThrow({ where: { id, ownerId: user.id } });
  await prisma.todo.update({ where: { id, ownerId: user.id }, data: { status, completedAt: nextCompletedAt(status, existing.status, existing.completedAt) } });
  await cascadeParentCompletion(id);
  revalidatePath("/todos");
  revalidatePath("/dashboard");
}

/** Kanban drag-and-drop: moves a card into `status`'s column, positioned between the two
 * given order values (same midpoint scheme as reorderTodoAction). */
export async function moveTodoAction(id: string, status: string, beforeOrder: number | null, afterOrder: number | null) {
  const user = await requirePerm("todos", 2);
  if (!isTodoStatus(status)) return;
  const existing = await prisma.todo.findUniqueOrThrow({ where: { id, ownerId: user.id } });
  let newOrder: number;
  if (beforeOrder !== null && afterOrder !== null) newOrder = (beforeOrder + afterOrder) / 2;
  else if (beforeOrder !== null) newOrder = beforeOrder + 1000;
  else if (afterOrder !== null) newOrder = afterOrder - 1000;
  else newOrder = 1000;
  await prisma.todo.update({ where: { id, ownerId: user.id }, data: { status, order: newOrder, completedAt: nextCompletedAt(status, existing.status, existing.completedAt) } });
  await cascadeParentCompletion(id);
  revalidatePath("/todos");
  revalidatePath("/dashboard");
}

export async function deleteTodoAction(id: string) {
  const user = await requirePerm("todos", 2);
  await prisma.todo.delete({ where: { id, ownerId: user.id } });
  revalidatePath("/todos");
  revalidatePath("/dashboard");
}
