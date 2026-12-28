"use server";

import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/guard";
import { accessLevel } from "@/lib/permissions";
import { listDir } from "@/lib/files";

export interface SearchResult {
  kind: "todo" | "file";
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

export async function searchAction(query: string): Promise<SearchResult[]> {
  const user = await requireUser();
  const q = query.trim();
  if (q.length < 2) return [];

  const results: SearchResult[] = [];

  if (accessLevel(user, "todos")) {
    const todos = await prisma.todo.findMany({
      where: { ownerId: user.id, privateData: null },
      orderBy: { createdAt: "desc" },
    });
    // Titles are encrypted in the database, so matching happens here.
    const needle = q.toLowerCase();
    for (const t of todos.filter((t) => t.title.toLowerCase().includes(needle)).slice(0, 5)) results.push({ kind: "todo", id: t.id, title: t.title, subtitle: t.project || "할일", href: "/todos" });
  }

  if (!accessLevel(user, "files")) return results;
  try {
    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > 3 || results.filter((r) => r.kind === "file").length >= 5) return;
      const entries = await listDir(dir);
      for (const e of entries) {
        if (results.filter((r) => r.kind === "file").length >= 5) return;
        if (e.name.toLowerCase().includes(q.toLowerCase())) {
          results.push({ kind: "file", id: e.relPath, title: e.name, subtitle: e.relPath, href: "/files" });
        }
        if (e.isDir) await walk(e.relPath, depth + 1);
      }
    };
    await walk("", 0);
  } catch {
    // ignore fs errors during search
  }

  return results;
}
