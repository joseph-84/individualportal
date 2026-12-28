import { NextResponse, type NextRequest } from "next/server";
import { apiRequirePerm } from "@/lib/guard";
import { driveResponse } from "@/lib/drive-api";
import { fileHeaders } from "@/lib/file-types";
import { openDriveFile } from "@/lib/google-drive";

/** Same contract as /api/files/content, plus the content version needed to save safely. */
export async function GET(req: NextRequest) {
  const auth = await apiRequirePerm("drive", 1);
  if ("error" in auth) return auth.error;

  const path = req.nextUrl.searchParams.get("path");
  const download = req.nextUrl.searchParams.get("download") === "1";
  if (!path) return NextResponse.json({ error: "path 파라미터가 필요합니다." }, { status: 400 });

  return driveResponse(async () => {
    const file = await openDriveFile(auth.user.id, path, download);
    return new NextResponse(file.body.body, {
      headers: { ...fileHeaders(file.contentType, download ? file.name : undefined), ...(file.version ? { "X-File-Version": file.version } : {}) },
    });
  });
}
