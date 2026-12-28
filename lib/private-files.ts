import "server-only";
import { prisma } from "./prisma";
import { readFileBuffer, writeFile } from "./files";
import { parsePrivateDoc } from "./private-item";

export class PrivateFileError extends Error {}

export async function privateOwnerOf(relPath: string): Promise<string | null> {
  try {
    return parsePrivateDoc((await readFileBuffer(relPath)).toString("utf-8"))?.ownerId ?? null;
  } catch {
    return null; // missing file or a directory
  }
}

/** Who may replace a document: `owner` is the owner of the current content if it is Private,
 * `next` the new content. Throws PrivateFileError when the write isn't allowed. */
export function assertPrivateWrite(owner: string | null, next: { ownerId: string } | null, opts: { userId?: string; unprivate?: boolean }): void {
  if (owner && owner !== opts.userId) throw new PrivateFileError("다른 사용자의 비공개 문서는 수정할 수 없습니다.");
  if (owner && !next && !opts.unprivate) throw new PrivateFileError("비공개 문서는 포털에서 잠금을 푼 뒤 수정할 수 있습니다.");
  if (next && next.ownerId !== opts.userId) throw new PrivateFileError("잘못된 비공개 문서입니다.");
}

/** The only way content should be written on behalf of a user or MCP: a Private document can be
 * replaced only by its owner, and with plaintext only when they explicitly asked for that. */
export async function writeUserFile(relPath: string, data: Buffer, opts: { userId?: string; unprivate?: boolean } = {}): Promise<void> {
  const owner = await privateOwnerOf(relPath);
  const next = parsePrivateDoc(data.toString("utf-8"));
  assertPrivateWrite(owner, next, opts);

  await writeFile(relPath, data);
  // A document that becomes Private must not stay reachable through links made before.
  if (next && !owner) await prisma.shareLink.updateMany({ where: { relPath, revoked: false }, data: { revoked: true } });
}
