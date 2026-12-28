import path from "node:path";
import { notFound } from "next/navigation";
import { pageAccess } from "@/lib/guard";
import { readFileBuffer, UnsafePathError } from "@/lib/files";
import { extOf } from "@/lib/file-types";
import { DocPage } from "@/components/DocPage";

/** Read-only rendered viewer for a .md/.html file from the file browser — used by
 * "새 창에서 보기" so the file opens as a formatted document instead of raw source. */
export default async function FileViewPage({ searchParams }: { searchParams: Promise<{ path?: string }> }) {
  await pageAccess("files");
  const { path: relPath } = await searchParams;
  const ext = extOf(relPath ?? "");
  if (!relPath || (ext !== "MD" && ext !== "HTML")) notFound();

  let content: string;
  try {
    content = (await readFileBuffer(relPath)).toString("utf-8");
  } catch (e) {
    if (e instanceof UnsafePathError) notFound();
    throw e;
  }
  return <DocPage label={`/${relPath}`} title={path.basename(relPath, path.extname(relPath))} format={ext === "HTML" ? "html" : "md"} content={content} />;
}
