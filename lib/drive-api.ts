import "server-only";
import { NextResponse } from "next/server";
import { DriveError } from "./google-drive";
import { PrivateFileError } from "./private-files";

/** Runs a /api/drive handler and turns its known errors into JSON responses. */
export async function driveResponse(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof DriveError) return NextResponse.json({ error: e.message, conflict: e.code === "conflict" }, { status: e.status });
    if (e instanceof PrivateFileError) return NextResponse.json({ error: e.message }, { status: 403 });
    console.error("[google-drive]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "작업을 완료할 수 없습니다." }, { status: 500 });
  }
}
