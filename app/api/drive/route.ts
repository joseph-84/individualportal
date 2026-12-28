import { NextResponse, type NextRequest } from "next/server";
import { apiRequirePerm } from "@/lib/guard";
import { driveResponse } from "@/lib/drive-api";
import { copyDriveItem, createDriveFile, createDriveFolder, listDrive, moveDriveItem, renameDriveItem, trashDriveItem, writeDriveFile } from "@/lib/google-drive";
import { writeAudit } from "@/lib/audit";

export async function GET(req: NextRequest) {
  const auth = await apiRequirePerm("drive", 1);
  if ("error" in auth) return auth.error;
  return driveResponse(async () => NextResponse.json({ entries: await listDrive(auth.user.id, req.nextUrl.searchParams.get("dir") || "") }));
}

/** Audit entries hold only ids: the log is shared, but Drive file names are personal. */
export async function POST(req: NextRequest) {
  const auth = await apiRequirePerm("drive", 2);
  if ("error" in auth) return auth.error;
  const { user } = auth;

  const body = await req.json().catch(() => null);
  const text = (key: string): string | undefined => (typeof body?.[key] === "string" ? body[key] : undefined);
  const [path, dir, name, to, content] = ["path", "dir", "name", "to", "content"].map(text);

  return driveResponse(async () => {
    switch (body?.action) {
      case "mkdir":
        if (!dir || !name) break;
        return NextResponse.json({ path: await createDriveFolder(user.id, dir, name) });
      case "create": {
        if (!dir || !name || content === undefined) break;
        const created = await createDriveFile(user.id, dir, name, Buffer.from(content, "utf-8"));
        await writeAudit(user, "drive.write", created);
        return NextResponse.json({ path: created });
      }
      case "write": {
        if (!path || content === undefined) break;
        const version = await writeDriveFile(user.id, path, Buffer.from(content, "utf-8"), { unprivate: body.unprivate === true, version: text("version") });
        await writeAudit(user, "drive.write", path);
        return NextResponse.json({ version });
      }
      case "delete":
        if (!path) break;
        await trashDriveItem(user.id, path);
        await writeAudit(user, "drive.delete", path);
        return NextResponse.json({ ok: true });
      case "rename":
        if (!path || !name) break;
        await renameDriveItem(user.id, path, name);
        await writeAudit(user, "drive.rename", path);
        return NextResponse.json({ ok: true });
      case "move":
      case "copy":
        if (!path || !to) break;
        await (body.action === "move" ? moveDriveItem : copyDriveItem)(user.id, path, to);
        await writeAudit(user, `drive.${body.action}`, path, { to });
        return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  });
}
