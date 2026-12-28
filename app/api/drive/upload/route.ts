import { NextResponse, type NextRequest } from "next/server";
import { apiRequirePerm } from "@/lib/guard";
import { driveResponse } from "@/lib/drive-api";
import { createDriveFile } from "@/lib/google-drive";
import { writeAudit } from "@/lib/audit";

export async function POST(req: NextRequest) {
  const auth = await apiRequirePerm("drive", 2);
  if ("error" in auth) return auth.error;

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const dir = String(form?.get("dir") || "");
  if (!(file instanceof File) || !dir) return NextResponse.json({ error: "업로드할 파일이 없습니다." }, { status: 400 });

  return driveResponse(async () => {
    const path = await createDriveFile(auth.user.id, dir, file.name, Buffer.from(await file.arrayBuffer()), true);
    await writeAudit(auth.user, "drive.write", path);
    return NextResponse.json({ path });
  });
}
