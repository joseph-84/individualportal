import "server-only";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { prisma } from "@/lib/prisma";
import type { CurrentUser } from "@/lib/session";
import { listDir, readFileBuffer, deleteEntry, renameOrMoveEntry, ensureDir, UnsafePathError } from "@/lib/files";
import { listScriptFiles, readScriptFile, writeScriptFile } from "@/lib/scripts-fs";
import { executeScript, ScriptRunError } from "@/lib/run-script";
import { generateShareToken } from "@/lib/share";
import { writeAudit } from "@/lib/audit";
import { nextCompletedAt, cascadeParentCompletion } from "@/lib/todo-status";
import { nextFavoriteOrder } from "@/lib/favorites";
import { normalizeUrl } from "@/lib/private-item";
import { PrivateFileError, privateOwnerOf, writeUserFile } from "@/lib/private-files";
import {
  addDriveRoot,
  browseDriveFolders,
  copyDriveItem,
  createDriveFile,
  createDriveFolder,
  describeDriveItem,
  DriveError,
  listDrive,
  listDriveAccounts,
  listDriveRoots,
  moveDriveItem,
  readDriveText,
  removeDriveRoot,
  renameDriveItem,
  trashDriveItem,
  writeDriveFile,
} from "@/lib/google-drive";
import { nextStickySpot, nextStickyNoteZ } from "@/lib/sticky-notes";

function ok(data: unknown): CallToolResult {
  return { content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }] };
}
function err(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

/** Shared preview-then-confirm gate for the destination-ambiguous "create" tools and the
 * irreversible delete/run tools (same set the web UI already gates behind a JS confirm()
 * dialog, plus run_script -- a wrong natural-language guess at *which* script to run is a
 * bigger risk than a misclick on an already-visible button). An MCP client calling without
 * confirm:true (the default/safe path) gets a text description of what *would* happen and
 * nothing is changed; only confirm:true performs the actual mutation. This is enforced here
 * server-side rather than relying on MCP "elicitation" (inconsistently supported across
 * clients, unconfirmed on mobile) -- the calling model is instructed via each tool's
 * description to present the preview to the user in chat and wait for explicit agreement
 * before re-calling with confirm:true, but even a model that ignores that instruction can't
 * skip the gate itself. */
const CONFIRM_FIELD = {
  confirm: z
    .boolean()
    .optional()
    .describe(
      "실제로 실행하려면 true로 설정하세요. 생략하거나 false면 아무것도 바꾸지 않고 무엇을 할 것인지 설명만 반환합니다 -- 반드시 먼저 사용자에게 계획을 말로 설명하고 명시적 동의를 받은 뒤에만 true로 다시 호출하세요."
    ),
};
const CONFIRM_NOTE =
  " confirm 없이(또는 false로) 먼저 호출해 계획을 확인하고, 그 내용을 사용자에게 보여준 뒤 동의를 받으면 confirm:true로 다시 호출하세요.";

const PRIVATE_LOCKED = "비공개(Private) 항목은 서버에서 읽거나 수정할 수 없습니다. 포털 웹 화면에서 수정하도록 사용자에게 안내하세요.";

/** Runs a Drive tool, reporting its expected failures as tool errors. */
async function driveTool(run: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return ok(await run());
  } catch (e) {
    if (e instanceof PrivateFileError) return err(PRIVATE_LOCKED);
    if (e instanceof DriveError) return err(e.message);
    console.error("[google-drive]", e instanceof Error ? e.message : e);
    return err("Google Drive 작업을 완료할 수 없습니다.");
  }
}
const DRIVE_PATH = z.string().describe("list_drive_roots 또는 list_drive_files가 돌려준 path 값 그대로 (이름이 아니라 ID로 된 경로)");

/** Private items only have placeholders in their readable columns; replace the ciphertext with
 * a flag so the model knows why. */
function visible<T extends { privateData: string | null }>({ privateData, ...row }: T) {
  return privateData ? { ...row, private: true } : row;
}

/** Builds a fresh McpServer bound to `user`. Callers only pass the admin (lib/api-auth.ts,
 * lib/oauth.ts), who may use every tool; todos/favorites/notes are personal data, so those tools
 * only ever touch rows owned by `user`. */
export function buildMcpServer(user: CurrentUser): McpServer {
  const server = new McpServer({ name: "individual-portal", version: "1.0.0" });

  // ---------- todos ----------
  server.registerTool(
    "list_todos",
    {
      title: "할일 목록",
      description: "할일 목록을 조회합니다.",
      inputSchema: { status: z.enum(["todo", "in_progress", "done"]).optional(), parentId: z.string().nullable().optional() },
    },
    async ({ status, parentId }) => {
      const where: Record<string, unknown> = { ownerId: user.id };
      if (status !== undefined) where.status = status;
      if (parentId !== undefined) where.parentId = parentId;
      const todos = await prisma.todo.findMany({ where, orderBy: { order: "asc" } });
      return ok(todos.map(visible));
    }
  );

  server.registerTool(
    "create_todo",
    {
      title: "할일 생성",
      description:
        "새 할일을 생성합니다. parentId를 주면 하위 할일이 됩니다. 자연어 요청은 할일/체크리스트/위키 중 어디에 넣을지 애매한 경우가 많으므로," +
        CONFIRM_NOTE,
      inputSchema: {
        title: z.string(),
        description: z.string().optional().describe("일반 텍스트 또는 HTML(굵게/목록/체크박스 등, 웹 UI의 리치 텍스트 에디터와 동일한 형식)"),
        project: z.string().optional(),
        tag: z.enum(["업무", "반복", "개인", "마감"]).optional(),
        repeat: z.string().optional(),
        dueAt: z.string().optional().describe("ISO date, e.g. 2026-09-10"),
        status: z.enum(["todo", "in_progress", "done"]).optional().describe("칸반 상태. 기본값 todo."),
        parentId: z.string().optional(),
        ...CONFIRM_FIELD,
      },
    },
    async (args) => {
      const parentId = args.parentId || null;
      if (args.confirm !== true) {
        return ok({
          preview: true,
          message: `아직 생성되지 않았습니다. 다음 내용으로 ${parentId ? "하위 할일을" : "할일을"} 생성하려 합니다: "${args.title}"${args.project ? ` (프로젝트: ${args.project})` : ""}${args.tag ? ` (태그: ${args.tag})` : ""}${args.dueAt ? ` (마감일: ${args.dueAt})` : ""}. 사용자에게 먼저 알리고 확인받은 후 confirm:true로 다시 호출하세요.`,
        });
      }
      if (parentId && !(await prisma.todo.findUnique({ where: { id: parentId, ownerId: user.id } }))) return err("상위 할일을 찾을 수 없습니다.");
      const last = await prisma.todo.findFirst({ where: { ownerId: user.id, parentId }, orderBy: { order: "desc" } });
      const status = args.status || "todo";
      const todo = await prisma.todo.create({
        data: {
          title: args.title,
          description: args.description || null,
          project: args.project || null,
          tag: args.tag || "업무",
          repeat: args.repeat || null,
          dueAt: args.dueAt ? new Date(args.dueAt) : null,
          status,
          completedAt: status === "done" ? new Date() : null,
          order: (last?.order ?? 0) + 1000,
          parentId,
          ownerId: user.id,
        },
      });
      return ok(visible(todo));
    }
  );

  server.registerTool(
    "update_todo",
    {
      title: "할일 수정",
      description: "할일의 필드를 수정합니다.",
      inputSchema: {
        id: z.string(),
        title: z.string().optional(),
        description: z.string().optional().describe("일반 텍스트 또는 HTML(굵게/목록/체크박스 등, 웹 UI의 리치 텍스트 에디터와 동일한 형식)"),
        project: z.string().optional(),
        tag: z.enum(["업무", "반복", "개인", "마감"]).optional(),
        repeat: z.string().optional(),
        dueAt: z.string().nullable().optional(),
        status: z.enum(["todo", "in_progress", "done"]).optional(),
      },
    },
    async ({ id, dueAt, status, ...rest }) => {
      const existing = await prisma.todo.findUniqueOrThrow({ where: { id, ownerId: user.id } });
      if (existing.privateData) return err(PRIVATE_LOCKED);
      const todo = await prisma.todo.update({
        where: { id, ownerId: user.id },
        data: {
          ...rest,
          ...(dueAt !== undefined ? { dueAt: dueAt ? new Date(dueAt) : null } : {}),
          ...(status !== undefined ? { status, completedAt: nextCompletedAt(status, existing.status, existing.completedAt) } : {}),
        },
      });
      await cascadeParentCompletion(id);
      return ok(visible(todo));
    }
  );

  server.registerTool(
    "reorder_todo",
    {
      title: "할일 순서 변경",
      description: "할일의 표시 순서를 변경합니다. 같은 부모(parentId)를 가진 할일 목록 내에서, 지정한 두 할일 사이로 이동시킵니다. 목록 맨 앞/뒤로 옮기려면 beforeId 또는 afterId 중 하나를 생략하세요.",
      inputSchema: {
        id: z.string(),
        beforeId: z.string().nullable().optional().describe("이 할일 바로 다음(뒤)으로 이동. 목록 맨 앞이면 생략."),
        afterId: z.string().nullable().optional().describe("이 할일 바로 앞으로 이동. 목록 맨 뒤면 생략."),
      },
    },
    async ({ id, beforeId, afterId }) => {
      const [before, after] = await Promise.all([
        beforeId ? prisma.todo.findUnique({ where: { id: beforeId, ownerId: user.id } }) : null,
        afterId ? prisma.todo.findUnique({ where: { id: afterId, ownerId: user.id } }) : null,
      ]);
      const beforeOrder = before?.order ?? null;
      const afterOrder = after?.order ?? null;
      let newOrder: number;
      if (beforeOrder !== null && afterOrder !== null) newOrder = (beforeOrder + afterOrder) / 2;
      else if (beforeOrder !== null) newOrder = beforeOrder + 1000;
      else if (afterOrder !== null) newOrder = afterOrder - 1000;
      else newOrder = 1000;
      const todo = await prisma.todo.update({ where: { id, ownerId: user.id }, data: { order: newOrder } });
      return ok(visible(todo));
    }
  );

  server.registerTool(
    "delete_todo",
    { title: "할일 삭제", description: "할일을 삭제합니다 (하위 할일도 함께 삭제, 되돌릴 수 없음)." + CONFIRM_NOTE, inputSchema: { id: z.string(), ...CONFIRM_FIELD } },
    async ({ id, confirm }) => {
      const todo = await prisma.todo.findUnique({ where: { id, ownerId: user.id }, include: { children: true } });
      if (!todo) return err("할일을 찾을 수 없습니다.");
      if (confirm !== true) {
        return ok({
          preview: true,
          message: `"${todo.title}"을(를) 삭제하려 합니다.${todo.children.length ? ` 하위 할일 ${todo.children.length}개도 함께 삭제됩니다.` : ""} 되돌릴 수 없습니다. 사용자에게 먼저 알리고 확인받은 후 confirm:true로 다시 호출하세요.`,
        });
      }
      await prisma.todo.delete({ where: { id, ownerId: user.id } });
      return ok({ deleted: id });
    }
  );

  // ---------- files ----------
  server.registerTool("list_files", { title: "파일 목록", description: "SYNC_FOLDER_PATH 내 폴더 내용을 나열합니다.", inputSchema: { dir: z.string().optional() } }, async ({ dir }) => {
    try {
      const entries = await listDir(dir || "");
      return ok(entries);
    } catch (e) {
      return err(e instanceof UnsafePathError ? e.message : "폴더를 읽을 수 없습니다.");
    }
  });

  server.registerTool("read_file", { title: "파일 읽기", description: "텍스트 파일 내용을 읽습니다 (최대 200KB). 바이너리 파일은 지원하지 않습니다.", inputSchema: { path: z.string() } }, async ({ path: relPath }) => {
    try {
      if (await privateOwnerOf(relPath)) return err(PRIVATE_LOCKED);
      const buf = await readFileBuffer(relPath);
      return ok(buf.toString("utf-8").slice(0, 200_000));
    } catch (e) {
      return err(e instanceof UnsafePathError ? e.message : "파일을 읽을 수 없습니다.");
    }
  });

  server.registerTool("write_file", { title: "파일 쓰기", description: "텍스트 파일을 생성하거나 덮어씁니다.", inputSchema: { path: z.string(), content: z.string() } }, async ({ path: relPath, content }) => {
    try {
      await writeUserFile(relPath, Buffer.from(content, "utf-8"), { userId: user.id });
      await writeAudit(user, "file.write", relPath, { via: "mcp" });
      return ok({ written: relPath });
    } catch (e) {
      return err(e instanceof UnsafePathError || e instanceof PrivateFileError ? e.message : "파일을 쓸 수 없습니다.");
    }
  });

  server.registerTool(
    "delete_file",
    { title: "파일/폴더 삭제", description: "파일 또는 폴더를 삭제합니다 (되돌릴 수 없음)." + CONFIRM_NOTE, inputSchema: { path: z.string(), ...CONFIRM_FIELD } },
    async ({ path: relPath, confirm }) => {
      if (confirm !== true) {
        return ok({ preview: true, message: `"${relPath}"을(를) 삭제하려 합니다. 폴더라면 내용물도 함께 삭제되고, 되돌릴 수 없습니다. 사용자에게 먼저 알리고 확인받은 후 confirm:true로 다시 호출하세요.` });
      }
      try {
        await deleteEntry(relPath);
        await writeAudit(user, "file.delete", relPath, { via: "mcp" });
        return ok({ deleted: relPath });
      } catch (e) {
        return err(e instanceof UnsafePathError ? e.message : "삭제할 수 없습니다.");
      }
    }
  );

  server.registerTool("rename_file", { title: "파일 이름변경/이동", description: "파일 또는 폴더 이름을 바꾸거나 이동합니다.", inputSchema: { from: z.string(), to: z.string() } }, async ({ from, to }) => {
    try {
      await renameOrMoveEntry(from, to);
      await writeAudit(user, "file.rename", from, { to, via: "mcp" });
      return ok({ from, to });
    } catch (e) {
      return err(e instanceof UnsafePathError ? e.message : "이동할 수 없습니다.");
    }
  });

  server.registerTool("mkdir", { title: "폴더 생성", description: "새 폴더를 만듭니다.", inputSchema: { dir: z.string() } }, async ({ dir }) => {
    try {
      await ensureDir(dir);
      return ok({ created: dir });
    } catch (e) {
      return err(e instanceof UnsafePathError ? e.message : "폴더를 만들 수 없습니다.");
    }
  });

  server.registerTool(
    "create_share_link",
    {
      title: "파일 공유 링크 생성",
      description:
        "파일을 공유하는 링크를 만듭니다. scope=public은 링크를 아는 누구나, scope=email_otp는 지정한 이메일로 매 방문마다 OTP를 보내 본인만 열람. permission=write(텍스트·.md·.html 등 문서에만 적용, 이미지/PDF는 항상 읽기전용)이면 방문자가 내용을 수정해 저장할 수 있음 -- public+write 조합은 링크를 아는 누구나 파일을 덮어쓸 수 있다는 뜻이니 주의. expiresInDays를 주면 그만큼 지난 뒤 자동 만료.",
      inputSchema: {
        path: z.string(),
        scope: z.enum(["email_otp", "public"]),
        email: z.string().optional(),
        permission: z.enum(["read", "write"]).default("read"),
        expiresInDays: z.number().int().positive().optional(),
      },
    },
    async ({ path: relPath, scope, email, permission, expiresInDays }) => {
      if (scope === "email_otp" && !email) return err("email_otp 방식은 email이 필요합니다.");
      if (await privateOwnerOf(relPath)) return err("비공개 문서는 공유할 수 없습니다.");
      const token = generateShareToken();
      const expiresAt = expiresInDays ? new Date(Date.now() + expiresInDays * 86_400_000) : null;
      await prisma.shareLink.create({
        data: { token, relPath, scope, email: scope === "email_otp" ? email : null, permission, expiresAt, createdById: user.id },
      });
      await writeAudit(user, "file.share", relPath, { scope, permission, expiresAt, via: "mcp" });
      return ok({ token, url: `/share/${token}` });
    }
  );

  server.registerTool("list_share_links", { title: "공유 링크 목록", description: "특정 파일의 활성 공유 링크를 조회합니다.", inputSchema: { path: z.string() } }, async ({ path: relPath }) => {
    const links = await prisma.shareLink.findMany({ where: { relPath, revoked: false } });
    return ok(links.map((l) => ({ id: l.id, token: l.token, scope: l.scope, email: l.email, permission: l.permission, expiresAt: l.expiresAt, createdAt: l.createdAt })));
  });

  server.registerTool("revoke_share_link", { title: "공유 링크 취소", description: "공유 링크를 취소합니다.", inputSchema: { id: z.string() } }, async ({ id }) => {
    await prisma.shareLink.update({ where: { id }, data: { revoked: true } });
    return ok({ revoked: id });
  });

  // ---------- google drive ----------
  // Accounts are connected and disconnected only in the web UI.
  server.registerTool(
    "list_drive_roots",
    { title: "구글 드라이브 root 목록", description: "연결된 Google 계정과 드라이브 트리의 최상단 폴더(root)를 조회합니다. 계정마다 root로 추가할 수 있는 공유 드라이브도 함께 보여줍니다. 계정 연결은 포털 웹 화면에서만 할 수 있습니다.", inputSchema: {} },
    () =>
      driveTool(async () => {
        const [accounts, roots] = await Promise.all([listDriveAccounts(user.id), listDriveRoots(user.id)]);
        return {
          roots: roots.map((r) => ({ path: r.id, name: r.name, accountId: r.accountId })),
          accounts: await Promise.all(
            accounts.map(async (a) => {
              const account = { accountId: a.id, email: a.email };
              if (a.needsReconnect) return { ...account, error: "연결이 만료되었습니다. 포털에서 다시 연결해야 합니다." };
              try {
                return { ...account, availableRoots: await browseDriveFolders(user.id, a.id) };
              } catch (e) {
                return { ...account, error: e instanceof DriveError ? e.message : "조회하지 못했습니다." };
              }
            })
          ),
        };
      })
  );

  server.registerTool(
    "add_drive_root",
    {
      title: "구글 드라이브 root 추가",
      description: "공유 드라이브나 자주 쓰는 폴더를 드라이브 트리의 최상단에 추가합니다. Drive의 내용은 바뀌지 않습니다.",
      inputSchema: { accountId: z.string(), folder: z.string().describe("폴더 ID, 공유 드라이브 ID, Drive 폴더 링크, 또는 내 드라이브를 뜻하는 root"), name: z.string().optional().describe("표시할 이름 (생략하면 폴더 이름)") },
    },
    ({ accountId, folder, name }) =>
      driveTool(async () => {
        const root = await addDriveRoot(user.id, accountId, folder, name);
        return { path: root.id, name: root.name };
      })
  );

  server.registerTool(
    "remove_drive_root",
    { title: "구글 드라이브 root 제거", description: "root를 목록에서만 뺍니다. 실제 폴더와 파일은 지워지지 않습니다.", inputSchema: { path: DRIVE_PATH } },
    ({ path }) =>
      driveTool(async () => {
        if (!(await removeDriveRoot(user.id, path))) throw new DriveError("root를 찾을 수 없습니다.", 404);
        return { removed: path };
      })
  );

  server.registerTool(
    "list_drive_files",
    { title: "구글 드라이브 파일 목록", description: "드라이브 폴더의 내용을 나열합니다. 하위 항목은 결과의 path로 다시 호출하세요.", inputSchema: { path: DRIVE_PATH } },
    ({ path }) => driveTool(async () => (await listDrive(user.id, path)).map(({ relPath, ...e }) => ({ path: relPath, ...e })))
  );

  server.registerTool(
    "read_drive_file",
    { title: "구글 드라이브 파일 읽기", description: "텍스트 파일 내용을 읽습니다 (최대 200KB). Google 문서·슬라이드는 텍스트로, 시트는 첫 시트를 CSV로 변환해 읽습니다. 바이너리 파일은 지원하지 않습니다.", inputSchema: { path: DRIVE_PATH } },
    ({ path }) =>
      driveTool(async () => {
        const file = await readDriveText(user.id, path, 200_000);
        if (file.private) throw new DriveError(PRIVATE_LOCKED);
        return file.text;
      })
  );

  server.registerTool(
    "write_drive_file",
    {
      title: "구글 드라이브 파일 쓰기",
      description: "텍스트 파일을 저장합니다. 기존 파일을 덮어쓰려면 path에 파일을, 새로 만들려면 path에 폴더를 넣고 name에 확장자를 포함한 파일 이름을 넣으세요. 같은 이름이 이미 있으면 만들지 않습니다. Google 문서 형식은 수정할 수 없습니다.",
      inputSchema: { path: DRIVE_PATH, name: z.string().optional().describe("새 파일을 만들 때만"), content: z.string() },
    },
    ({ path, name, content }) =>
      driveTool(async () => {
        const data = Buffer.from(content, "utf-8");
        const written = name ? await createDriveFile(user.id, path, name, data) : path;
        if (!name) await writeDriveFile(user.id, path, data);
        await writeAudit(user, "drive.write", written, { via: "mcp" });
        return { written };
      })
  );

  server.registerTool(
    "move_drive_file",
    {
      title: "구글 드라이브 이름변경/이동/복사",
      description: "파일 또는 폴더의 이름을 바꾸거나(name), 같은 계정의 다른 폴더로 옮깁니다(to). copy:true면 옮기지 않고 복사합니다.",
      inputSchema: { path: DRIVE_PATH, name: z.string().optional(), to: DRIVE_PATH.optional(), copy: z.boolean().optional() },
    },
    ({ path, name, to, copy }) =>
      driveTool(async () => {
        if (!name === !to) throw new DriveError("name(이름변경)과 to(이동/복사) 중 하나만 지정하세요.");
        if (name) await renameDriveItem(user.id, path, name);
        else if (copy) await copyDriveItem(user.id, path, to!);
        else await moveDriveItem(user.id, path, to!);
        await writeAudit(user, name ? "drive.rename" : copy ? "drive.copy" : "drive.move", path, { ...(to ? { to } : {}), via: "mcp" });
        return { done: path };
      })
  );

  server.registerTool(
    "delete_drive_file",
    { title: "구글 드라이브 파일/폴더 삭제", description: "파일 또는 폴더를 Drive 휴지통으로 보냅니다 (30일 안에 Drive에서 복원 가능)." + CONFIRM_NOTE, inputSchema: { path: DRIVE_PATH, ...CONFIRM_FIELD } },
    ({ path, confirm }) =>
      driveTool(async () => {
        if (confirm !== true) {
          const item = await describeDriveItem(user.id, path);
          return { preview: true, message: `${item.isDir ? "폴더" : "파일"} "${item.name}"을(를) Drive 휴지통으로 보내려 합니다.${item.isDir ? " 안의 내용물도 함께 이동합니다." : ""} 사용자에게 먼저 알리고 확인받은 후 confirm:true로 다시 호출하세요.` };
        }
        await trashDriveItem(user.id, path);
        await writeAudit(user, "drive.delete", path, { via: "mcp" });
        return { trashed: path };
      })
  );

  server.registerTool(
    "create_drive_folder",
    { title: "구글 드라이브 폴더 생성", description: "드라이브에 새 폴더를 만듭니다.", inputSchema: { path: DRIVE_PATH.describe("새 폴더를 만들 상위 폴더의 path"), name: z.string() } },
    ({ path, name }) => driveTool(async () => ({ path: await createDriveFolder(user.id, path, name) }))
  );

  // ---------- automation ----------
  server.registerTool("list_scripts", { title: "자동화 스크립트 목록", description: "등록된 화이트리스트 스크립트를 조회합니다.", inputSchema: {} }, async () => {
    const scripts = await prisma.scriptDef.findMany({ include: { runs: { orderBy: { startedAt: "desc" }, take: 1 } } });
    return ok(scripts);
  });

  server.registerTool(
    "run_script",
    {
      title: "스크립트 실행",
      description: "화이트리스트 스크립트를 실행합니다. 자연어 요청만으로 어떤 스크립트를 돌릴지 잘못 판단하면 되돌리기 어려운 부작용이 있을 수 있으므로," + CONFIRM_NOTE,
      inputSchema: { id: z.string(), ...CONFIRM_FIELD },
    },
    async ({ id, confirm }) => {
      const script = await prisma.scriptDef.findUnique({ where: { id } });
      if (!script) return err("스크립트를 찾을 수 없습니다.");
      if (confirm !== true) {
        return ok({ preview: true, message: `스크립트 "${script.file}"(${script.description})를 실행하려 합니다. 사용자에게 먼저 알리고 확인받은 후 confirm:true로 다시 호출하세요.` });
      }
      try {
        const result = await executeScript(id, "manual", user.id);
        return ok(result);
      } catch (e) {
        return err(e instanceof ScriptRunError ? e.message : "스크립트를 실행할 수 없습니다.");
      }
    }
  );

  server.registerTool("get_run_logs", { title: "실행 로그 조회", description: "최근 스크립트 실행 로그를 조회합니다.", inputSchema: { scriptId: z.string().optional(), limit: z.number().max(50).optional() } }, async ({ scriptId, limit }) => {
    const runs = await prisma.scriptRun.findMany({
      where: scriptId ? { scriptId } : undefined,
      orderBy: { startedAt: "desc" },
      take: limit || 20,
      include: { script: true },
    });
    return ok(runs);
  });

  server.registerTool("read_script_file", { title: "스크립트 코드 읽기", description: "스크립트 파일 소스를 읽습니다.", inputSchema: { file: z.string() } }, async ({ file }) => {
    try {
      return ok(await readScriptFile(file));
    } catch {
      return err("파일을 읽을 수 없습니다.");
    }
  });

  server.registerTool("write_script_file", { title: "스크립트 코드 쓰기", description: "스크립트 파일 소스를 저장합니다.", inputSchema: { file: z.string(), content: z.string() } }, async ({ file, content }) => {
    if (file.includes("/") || file.includes("..")) return err("잘못된 파일명입니다.");
    await writeScriptFile(file, content);
    await writeAudit(user, "script.save", file, { via: "mcp" });
    return ok({ written: file });
  });

  server.registerTool("list_script_files", { title: "스크립트 파일 목록", description: "SCRIPTS_PATH의 파일 목록을 조회합니다.", inputSchema: {} }, async () => {
    return ok(await listScriptFiles());
  });

  // ---------- favorites ----------
  server.registerTool("list_favorites", { title: "즐겨찾기 목록", description: "즐겨찾기(문서·URL) 목록을 조회합니다.", inputSchema: { folder: z.string().optional() } }, async ({ folder }) => {
    // folder/title are encrypted in the database, so filter and sort here.
    const all = await prisma.favorite.findMany({ where: { ownerId: user.id } });
    const favorites = all.filter((f) => folder === undefined || f.folder === folder);
    return ok(favorites.sort((a, b) => a.folder.localeCompare(b.folder, "ko") || a.title.localeCompare(b.title, "ko")).map(visible));
  });

  server.registerTool(
    "create_favorite",
    { title: "즐겨찾기 추가", description: "새 즐겨찾기를 추가합니다.", inputSchema: { title: z.string(), url: z.string(), folder: z.string().optional() } },
    async (args) => {
      const folder = args.folder || "";
      const order = await nextFavoriteOrder(user.id);
      const favorite = await prisma.favorite.create({ data: { title: args.title, url: normalizeUrl(args.url), folder, order, ownerId: user.id } });
      return ok(visible(favorite));
    }
  );

  server.registerTool(
    "update_favorite",
    { title: "즐겨찾기 수정", description: "즐겨찾기의 제목·URL·폴더를 수정합니다.", inputSchema: { id: z.string(), title: z.string().optional(), url: z.string().optional(), folder: z.string().optional() } },
    async ({ id, ...rest }) => {
      const existing = await prisma.favorite.findUniqueOrThrow({ where: { id, ownerId: user.id } });
      if (existing.privateData) return err(PRIVATE_LOCKED);
      const favorite = await prisma.favorite.update({ where: { id, ownerId: user.id }, data: rest });
      return ok(visible(favorite));
    }
  );

  server.registerTool(
    "delete_favorite",
    { title: "즐겨찾기 삭제", description: "즐겨찾기를 삭제합니다 (되돌릴 수 없음)." + CONFIRM_NOTE, inputSchema: { id: z.string(), ...CONFIRM_FIELD } },
    async ({ id, confirm }) => {
      const favorite = await prisma.favorite.findUnique({ where: { id, ownerId: user.id } });
      if (!favorite) return err("즐겨찾기를 찾을 수 없습니다.");
      if (confirm !== true) {
        return ok({ preview: true, message: `즐겨찾기 "${favorite.title}"을(를) 삭제하려 합니다. 사용자에게 먼저 알리고 확인받은 후 confirm:true로 다시 호출하세요.` });
      }
      await prisma.favorite.delete({ where: { id, ownerId: user.id } });
      return ok({ deleted: id });
    }
  );

  // ---------- sticky notes ----------
  server.registerTool("list_notes", { title: "메모 목록", description: "메모 목록을 조회합니다(쌓임 순서).", inputSchema: {} }, async () => {
    const notes = await prisma.stickyNote.findMany({ where: { ownerId: user.id }, orderBy: { z: "asc" } });
    return ok(notes.map(visible));
  });

  server.registerTool(
    "create_note",
    { title: "메모 추가", description: "새 메모를 추가합니다(보드에 빈 자리를 찾아 배치).", inputSchema: { content: z.string().optional(), color: z.string().optional() } },
    async (args) => {
      const spot = await nextStickySpot(user.id);
      const z = await nextStickyNoteZ(user.id);
      const note = await prisma.stickyNote.create({
        data: { content: args.content ?? "", color: args.color ?? spot.color, x: spot.x, y: spot.y, z, ownerId: user.id },
      });
      return ok(visible(note));
    }
  );

  server.registerTool(
    "update_note",
    {
      title: "메모 수정",
      description: "메모의 제목·내용·색상·위치·크기·접힘 상태를 수정합니다.",
      inputSchema: {
        id: z.string(),
        title: z.string().optional(),
        content: z.string().optional(),
        color: z.string().optional(),
        x: z.number().optional(),
        y: z.number().optional(),
        width: z.number().optional(),
        height: z.number().optional(),
        collapsed: z.boolean().optional(),
      },
    },
    async ({ id, ...rest }) => {
      const existing = await prisma.stickyNote.findUniqueOrThrow({ where: { id, ownerId: user.id } });
      if (existing.privateData) return err(PRIVATE_LOCKED);
      const note = await prisma.stickyNote.update({ where: { id, ownerId: user.id }, data: rest });
      return ok(visible(note));
    }
  );

  server.registerTool(
    "delete_note",
    { title: "메모 삭제", description: "메모를 삭제합니다 (되돌릴 수 없음)." + CONFIRM_NOTE, inputSchema: { id: z.string(), ...CONFIRM_FIELD } },
    async ({ id, confirm }) => {
      const note = await prisma.stickyNote.findUnique({ where: { id, ownerId: user.id } });
      if (!note) return err("메모를 찾을 수 없습니다.");
      if (confirm !== true) {
        return ok({ preview: true, message: `메모 "${(note.privateData ? note.title : note.content || "(빈 메모)").slice(0, 30)}"을(를) 삭제하려 합니다. 사용자에게 먼저 알리고 확인받은 후 confirm:true로 다시 호출하세요.` });
      }
      await prisma.stickyNote.delete({ where: { id, ownerId: user.id } });
      return ok({ deleted: id });
    }
  );

  // ---------- audit log ----------
  server.registerTool("list_audit_log", { title: "감사 로그 조회", description: "계정·스크립트·파일 변경 이력을 조회합니다.", inputSchema: { limit: z.number().max(200).optional() } }, async ({ limit }) => {
    const logs = await prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: limit || 50 });
    return ok(logs);
  });

  return server;
}
