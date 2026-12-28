import { notFound } from "next/navigation";
import { pageAccess } from "@/lib/guard";
import { extOf } from "@/lib/file-types";
import { DriveError, openDriveFile } from "@/lib/google-drive";
import { DocPage } from "@/components/DocPage";

/** Google Drive counterpart of /files/view. */
export default async function DriveViewPage({ searchParams }: { searchParams: Promise<{ path?: string }> }) {
  const { user } = await pageAccess("drive");
  const { path } = await searchParams;
  if (!path) notFound();

  let file: Awaited<ReturnType<typeof openDriveFile>>;
  try {
    file = await openDriveFile(user.id, path);
  } catch (e) {
    if (e instanceof DriveError) return <p style={{ padding: 30, fontSize: 13, color: "var(--err)" }}>{e.message}</p>;
    throw e;
  }
  const ext = extOf(file.name);
  if (ext !== "MD" && ext !== "HTML") {
    await file.body.body?.cancel();
    notFound();
  }
  return <DocPage label={file.name} title={file.name.replace(/\.[^.]+$/, "")} format={ext === "HTML" ? "html" : "md"} content={await file.body.text()} />;
}
