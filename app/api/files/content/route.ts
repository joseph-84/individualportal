import { NextResponse, type NextRequest } from "next/server";
import path from "node:path";
import { apiRequirePerm } from "@/lib/guard";
import { readFileBuffer, UnsafePathError } from "@/lib/files";
import { contentTypeOf, extOf, fileHeaders } from "@/lib/file-types";

/** Always serves raw bytes with the correct Content-Type (never JSON-wrapped), so the URL
 * can be opened directly in a browser tab/window (used by the "새 창에서 보기" preview button). */
export async function GET(req: NextRequest) {
  const auth = await apiRequirePerm("files", 1);
  if ("error" in auth) return auth.error;

  const relPath = req.nextUrl.searchParams.get("path");
  const download = req.nextUrl.searchParams.get("download") === "1";
  if (!relPath) return NextResponse.json({ error: "path 파라미터가 필요합니다." }, { status: 400 });

  try {
    const buf = await readFileBuffer(relPath);
    const name = path.basename(relPath);
    return new NextResponse(new Uint8Array(buf), { headers: fileHeaders(contentTypeOf(extOf(name)), download ? name : undefined) });
  } catch (e) {
    if (e instanceof UnsafePathError) return NextResponse.json({ error: e.message }, { status: 400 });
    return NextResponse.json({ error: "파일을 읽을 수 없습니다." }, { status: 404 });
  }
}
