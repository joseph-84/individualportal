/** Rules shared by server and browser for storing Private items (see lib/vault-crypto.ts). */

export const PRIVATE_TITLE = "🔒 비공개 항목";

const BLOB = /^pv1:[A-Za-z0-9+/]+={0,2}$/;

/** Validates ciphertext coming from the browser. Only the shape can be checked here: the server
 * has no key. */
export function assertPrivateBlob(value: unknown): string {
  if (typeof value !== "string" || !BLOB.test(value)) throw new Error("잘못된 비공개 데이터입니다.");
  return value;
}

/** Decides what a form submission does to an item's private state. Turning a Private item back
 * into a normal one must be explicit, so a stale or locked page can't overwrite ciphertext it
 * was unable to read. */
export function readPrivateField(formData: FormData, currentlyPrivate: boolean): string | null {
  const raw = formData.get("privateData");
  if (raw !== null) return assertPrivateBlob(raw);
  if (currentlyPrivate && formData.get("unprivate") !== "1") throw new Error("비공개 항목은 잠금을 푼 뒤 수정할 수 있습니다.");
  return null;
}

// ---------- documents on disk: one text line naming the owner, then the ciphertext ----------

const DOC_PREFIX = "PORTAL-PRIVATE:v1:";

export function formatPrivateDoc(ownerId: string, blob: string): string {
  return `${DOC_PREFIX}${ownerId}:${blob}`;
}
export function parsePrivateDoc(content: string): { ownerId: string; blob: string } | null {
  if (!content.startsWith(DOC_PREFIX)) return null;
  const rest = content.slice(DOC_PREFIX.length);
  const i = rest.indexOf(":");
  const blob = rest.slice(i + 1).trim();
  return i > 0 && BLOB.test(blob) ? { ownerId: rest.slice(0, i), blob } : null;
}

export function normalizeUrl(raw: string): string {
  const url = raw.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("/")) return url;
  return `https://${url}`;
}
