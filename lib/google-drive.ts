import "server-only";
import { prisma } from "./prisma";
import type { FileEntry } from "./files";
import { contentTypeOf, extOf } from "./file-types";
import { assertPrivateWrite } from "./private-files";
import { parsePrivateDoc } from "./private-item";
import type { GoogleIdentity, GoogleTokens } from "./google-login";

/** Google Drive as a file tree. Every function takes the portal user's id first and only ever
 * uses that user's own connected accounts.
 *
 * Drive has no paths (names repeat, items are identified by id), so a "path" here is
 * `<rootId>/<itemId>/<itemId>...`: it behaves like a file path (parent = everything before the
 * last slash) while the last segment is all the API needs. A shortcut is `<shortcutId>.<targetId>`:
 * opening it follows the target, but rename/move/delete act on the shortcut itself. */

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";
export const DRIVE_CALLBACK_PATH = "/api/drive/oauth/callback";
export const DRIVE_OAUTH_COOKIE = "google_drive_oauth";
export const DRIVE_OAUTH_COOKIE_PATH = "/api/drive/oauth";

const FOLDER = "application/vnd.google-apps.folder";
const SHORTCUT = "application/vnd.google-apps.shortcut";
const OFFICE = "application/vnd.openxmlformats-officedocument";
/** Google's own formats have no bytes of their own and must be exported. */
const NATIVE: Record<string, { ext: string; download: { mime: string; ext: string }; text?: string }> = {
  "application/vnd.google-apps.document": { ext: "GDOC", download: { mime: `${OFFICE}.wordprocessingml.document`, ext: "docx" }, text: "text/plain" },
  "application/vnd.google-apps.spreadsheet": { ext: "GSHEET", download: { mime: `${OFFICE}.spreadsheetml.sheet`, ext: "xlsx" }, text: "text/csv" },
  "application/vnd.google-apps.presentation": { ext: "GSLIDE", download: { mime: `${OFFICE}.presentationml.presentation`, ext: "pptx" }, text: "text/plain" },
  "application/vnd.google-apps.drawing": { ext: "GDRAW", download: { mime: "application/pdf", ext: "pdf" } },
};
const isNative = (mime: string) => mime.startsWith("application/vnd.google-apps.");

const FIELDS = "id,name,mimeType,size,modifiedTime,md5Checksum,webViewLink,parents,driveId,capabilities(canEdit),shortcutDetails";
const MAX_LIST_PAGES = 5; // of 1000 entries each
const MAX_COPY_ITEMS = 200;

export class DriveError extends Error {
  constructor(message: string, readonly status = 400, readonly code?: "conflict") {
    super(message);
  }
}

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  md5Checksum?: string;
  webViewLink?: string;
  parents?: string[];
  driveId?: string;
  capabilities?: { canEdit?: boolean };
  shortcutDetails?: { targetId: string; targetMimeType: string };
}

// ---------- accounts ----------

export async function listDriveAccounts(ownerId: string) {
  return prisma.driveAccount.findMany({
    where: { ownerId },
    orderBy: { createdAt: "asc" },
    select: { id: true, ownerId: true, email: true, needsReconnect: true },
  });
}

/** Stores a freshly authorized account (or renews one already connected) and gives a new one its
 * default "내 드라이브" root. */
export async function saveDriveAccount(ownerId: string, identity: GoogleIdentity, tokens: GoogleTokens): Promise<void> {
  if (!tokens.scope?.split(" ").includes(DRIVE_SCOPE)) throw new DriveError("Google Drive 접근 권한이 선택되지 않았습니다. 다시 연결하면서 권한을 체크하세요.");
  if (!tokens.refresh_token) throw new DriveError("Google이 갱신 토큰을 주지 않았습니다. 다시 시도하세요.");
  const fields = {
    email: identity.email,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: new Date(Date.now() + tokens.expires_in * 1000),
    needsReconnect: false,
  };
  const existing = await prisma.driveAccount.findFirst({ where: { ownerId, googleSub: identity.sub }, select: { id: true } });
  if (existing) {
    await prisma.driveAccount.update({ where: { id: existing.id, ownerId }, data: fields });
    return;
  }
  const account = await prisma.driveAccount.create({ data: { ownerId, googleSub: identity.sub, ...fields } });
  try {
    await addDriveRoot(ownerId, account.id, "root", "내 드라이브");
  } catch (e) {
    // Don't leave a half-connected account behind (e.g. Drive API not enabled in the project).
    await prisma.driveAccount.delete({ where: { id: account.id, ownerId } });
    throw e;
  }
}

/** Forgets the tokens. They are not revoked at Google: that would cancel every grant this OAuth
 * client has from the account, including the Calendar integration. */
export async function removeDriveAccount(ownerId: string, accountId: string): Promise<void> {
  await prisma.driveAccount.deleteMany({ where: { id: accountId, ownerId } });
}

async function accessToken(ownerId: string, accountId: string, forceRefresh = false): Promise<string> {
  const account = await prisma.driveAccount.findUnique({ where: { id: accountId, ownerId } });
  if (!account) throw new DriveError("연결된 Google 계정을 찾을 수 없습니다.", 404);
  if (!forceRefresh && account.expiresAt.getTime() > Date.now() + 60_000) return account.accessToken;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
      refresh_token: account.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    const reason = (await res.json().catch(() => ({}))).error;
    if (reason !== "invalid_grant") throw new DriveError("Google 인증을 갱신하지 못했습니다. 잠시 후 다시 시도하세요.", 502);
    await prisma.driveAccount.update({ where: { id: accountId, ownerId }, data: { needsReconnect: true } });
    throw new DriveError(`${account.email} 계정의 Google 연결이 만료되었습니다. 다시 연결하세요.`, 409);
  }
  const tokens: GoogleTokens = await res.json();
  await prisma.driveAccount.update({
    where: { id: accountId, ownerId },
    data: { accessToken: tokens.access_token, expiresAt: new Date(Date.now() + tokens.expires_in * 1000) },
  });
  return tokens.access_token;
}

// ---------- API client ----------

const REASONS: Record<string, string> = {
  insufficientFilePermissions: "이 항목을 수정할 권한이 없습니다.",
  insufficientParentPermissions: "대상 폴더에 쓸 권한이 없습니다.",
  cannotDownloadFile: "소유자가 이 파일의 다운로드를 막았습니다.",
  exportSizeLimitExceeded: "문서가 너무 커서 내보낼 수 없습니다. Google에서 여세요.",
  storageQuotaExceeded: "Google Drive 저장 공간이 부족합니다.",
  accessNotConfigured: "Google Cloud 프로젝트에서 Google Drive API를 사용 설정하세요.",
  rateLimitExceeded: "Google 요청 한도를 넘었습니다. 잠시 후 다시 시도하세요.",
  userRateLimitExceeded: "Google 요청 한도를 넘었습니다. 잠시 후 다시 시도하세요.",
};

/** A Drive session bound to one account of one portal user. */
class Drive {
  constructor(readonly ownerId: string, readonly accountId: string) {}

  async request(url: string, init: { method?: string; headers?: Record<string, string>; body?: BodyInit } = {}): Promise<Response> {
    const send = async (force: boolean) =>
      fetch(url, { ...init, cache: "no-store", headers: { ...init.headers, Authorization: `Bearer ${await accessToken(this.ownerId, this.accountId, force)}` } });
    let res = await send(false);
    if (res.status === 401) res = await send(true);
    if (res.ok) return res;

    const body = await res.json().catch(() => null);
    const reason: string | undefined = body?.error?.errors?.[0]?.reason;
    console.error("[google-drive]", init.method ?? "GET", res.status, reason ?? "");
    if (reason && REASONS[reason]) throw new DriveError(REASONS[reason], res.status);
    if (res.status === 404) throw new DriveError("Google Drive에서 항목을 찾을 수 없습니다.", 404);
    throw new DriveError("Google Drive 작업을 완료할 수 없습니다.", res.status === 403 ? 403 : 502);
  }

  url(path: string, query: Record<string, string> = {}, base = API): string {
    // Only the file methods know this flag, and `export` isn't one of them.
    const shared: Record<string, string> = path.startsWith("files") && !path.endsWith("/export") ? { supportsAllDrives: "true" } : {};
    return `${base}/${path}?${new URLSearchParams({ ...shared, ...query })}`;
  }

  async json<T>(path: string, query: Record<string, string> = {}, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const res = await this.request(this.url(path, query), {
      method: init.method,
      ...(init.body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.body) }),
    });
    return res.json();
  }

  file(id: string): Promise<DriveFile> {
    return this.json(`files/${id}`, { fields: FIELDS });
  }

  async query(q: string, driveId: string | null): Promise<DriveFile[]> {
    const out: DriveFile[] = [];
    let pageToken = "";
    for (let page = 0; page < MAX_LIST_PAGES; page++) {
      const res = await this.json<{ files: DriveFile[]; nextPageToken?: string }>("files", {
        q,
        pageSize: "1000",
        fields: `nextPageToken,files(${FIELDS})`,
        orderBy: "folder,name_natural",
        includeItemsFromAllDrives: "true",
        ...(driveId ? { corpora: "drive", driveId } : {}),
        ...(pageToken ? { pageToken } : {}),
      });
      out.push(...res.files);
      if (!res.nextPageToken) return out;
      pageToken = res.nextPageToken;
    }
    throw new DriveError(`항목이 ${MAX_LIST_PAGES * 1000}개를 넘는 폴더는 표시할 수 없습니다. 하위 폴더를 root로 추가하세요.`);
  }

  children(folderId: string, driveId: string | null, extra = ""): Promise<DriveFile[]> {
    return this.query(`'${folderId}' in parents and trashed = false${extra}`, driveId);
  }

  create(name: string, parentId: string, mimeType?: string): Promise<DriveFile> {
    return this.json("files", { fields: FIELDS }, { method: "POST", body: { name, parents: [parentId], ...(mimeType ? { mimeType } : {}) } });
  }

  copy(id: string, name: string, parentId: string): Promise<DriveFile> {
    return this.json(`files/${id}/copy`, { fields: "id" }, { method: "POST", body: { name, parents: [parentId] } });
  }

  /** Creates (`meta.parents`) or, with `id`, replaces the content of a file. */
  async upload(data: Buffer, mime: string, meta: { name?: string; parents?: string[] }, id?: string): Promise<DriveFile> {
    const start = await this.request(this.url(id ? `files/${id}` : "files", { uploadType: "resumable", fields: FIELDS }, UPLOAD), {
      method: id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": mime },
      body: JSON.stringify(meta),
    });
    const session = start.headers.get("location");
    if (!session) throw new DriveError("Google Drive 업로드를 시작하지 못했습니다.", 502);
    const res = await this.request(session, { method: "PUT", headers: { "Content-Type": mime }, body: new Uint8Array(data) });
    return res.json();
  }

  /** Owner of the current content if it is a Private document. Reads only the first bytes. */
  async privateOwner(file: DriveFile): Promise<string | null> {
    if (!Number(file.size)) return null;
    const res = await this.request(this.url(`files/${file.id}`, { alt: "media" }), { headers: { Range: "bytes=0-255" } });
    return parsePrivateDoc((await res.text()).slice(0, 256))?.ownerId ?? null;
  }
}

// ---------- paths ----------

const SEGMENT = /^([\w-]+)(?:\.([\w-]+))?$/;

interface Located {
  drive: Drive;
  driveId: string | null;
  /** The item itself (for a shortcut: the shortcut). */
  self: string;
  /** What opening it leads to. */
  target: string;
  isRoot: boolean;
}

async function locate(ownerId: string, path: string): Promise<Located> {
  const [rootId, ...rest] = path.split("/");
  const root = rootId ? await prisma.driveRoot.findUnique({ where: { id: rootId, ownerId } }) : null;
  if (!root) throw new DriveError("root를 찾을 수 없습니다. 새로고침해 주세요.", 404);
  const at = { drive: new Drive(ownerId, root.accountId), driveId: root.driveId };
  if (rest.length === 0) return { ...at, self: root.folderId, target: root.folderId, isRoot: true };
  const m = rest.every((s) => SEGMENT.test(s)) && SEGMENT.exec(rest[rest.length - 1]);
  if (!m) throw new DriveError("잘못된 경로입니다.");
  return { ...at, self: m[1], target: m[2] ?? m[1], isRoot: false };
}

/** An item that can be renamed, moved or deleted: anything but a root. */
async function locateItem(ownerId: string, path: string): Promise<Located> {
  const at = await locate(ownerId, path);
  if (at.isRoot) throw new DriveError("root 자체는 바꿀 수 없습니다. root 관리에서 목록만 편집할 수 있습니다.");
  return at;
}

function toEntry(dir: string, f: DriveFile): FileEntry {
  const mime = f.shortcutDetails?.targetMimeType ?? f.mimeType;
  const isDir = mime === FOLDER;
  return {
    name: f.name,
    relPath: `${dir}/${f.id}${f.shortcutDetails ? `.${f.shortcutDetails.targetId}` : ""}`,
    isDir,
    size: Number(f.size ?? 0),
    mtime: f.modifiedTime ?? "",
    ext: isDir ? "" : NATIVE[mime]?.ext ?? (isNative(mime) ? "GOOGLE" : extOf(f.name)),
    readOnly: f.capabilities?.canEdit === false || (!isDir && isNative(mime)),
    link: f.webViewLink,
  };
}

function checkName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 255) throw new DriveError("이름을 확인하세요.");
  return trimmed;
}

// ---------- browsing and files ----------

export async function listDrive(ownerId: string, dir: string): Promise<FileEntry[]> {
  if (!dir) {
    const [roots, accounts] = await Promise.all([listDriveRoots(ownerId), listDriveAccounts(ownerId)]);
    const email = new Map(accounts.map((a) => [a.id, a.email]));
    return roots.map((r) => ({ name: r.name, relPath: r.id, isDir: true, size: 0, mtime: "", ext: "", hint: email.get(r.accountId) }));
  }
  const at = await locate(ownerId, dir);
  return (await at.drive.children(at.target, at.driveId)).map((f) => toEntry(dir, f));
}

/** Streams a file's bytes. Google's own formats are exported: PDF to look at, Office to download.
 * `version` identifies the content for writeDriveFile's conflict check. */
export async function openDriveFile(ownerId: string, path: string, download = false): Promise<{ name: string; contentType: string; version: string | null; body: Response }> {
  const { drive, target } = await locate(ownerId, path);
  // Metadata first: if the file changes in between, the stale version makes a later save conflict
  // instead of silently overwriting.
  const file = await drive.file(target);
  if (isNative(file.mimeType)) {
    const native = NATIVE[file.mimeType];
    if (!native) throw new DriveError("Google에서만 열 수 있는 형식입니다.");
    const as = download ? native.download : { mime: "application/pdf", ext: "pdf" };
    return { name: `${file.name}.${as.ext}`, contentType: as.mime, version: null, body: await exportFile(drive, target, as.mime) };
  }
  return {
    name: file.name,
    contentType: contentTypeOf(extOf(file.name)),
    version: file.md5Checksum ?? null,
    body: await drive.request(drive.url(`files/${target}`, { alt: "media" })),
  };
}

function exportFile(drive: Drive, id: string, mimeType: string): Promise<Response> {
  return drive.request(drive.url(`files/${id}/export`, { mimeType }));
}

/** Text of a file for MCP. Google documents come out as plain text, spreadsheets as CSV. */
export async function readDriveText(ownerId: string, path: string, maxBytes: number): Promise<{ text: string; private: boolean }> {
  const { drive, target } = await locate(ownerId, path);
  const file = await drive.file(target);
  if (isNative(file.mimeType)) {
    const as = NATIVE[file.mimeType]?.text;
    if (!as) throw new DriveError("텍스트로 읽을 수 없는 형식입니다.");
    return { text: (await (await exportFile(drive, target, as)).text()).slice(0, maxBytes), private: false };
  }
  if (!Number(file.size)) return { text: "", private: false };
  const res = await drive.request(drive.url(`files/${target}`, { alt: "media" }), { headers: { Range: `bytes=0-${maxBytes - 1}` } });
  const text = await res.text();
  if (text.includes("\0")) throw new DriveError("바이너리 파일은 읽을 수 없습니다.");
  return { text, private: !!parsePrivateDoc(text) };
}

export interface DriveWriteOptions {
  unprivate?: boolean;
  /** Content version the edit started from. When given and no longer current, nothing is written. */
  version?: string;
}

async function replaceContent(ownerId: string, drive: Drive, id: string, data: Buffer, opts: DriveWriteOptions): Promise<string | null> {
  const file = await drive.file(id);
  if (isNative(file.mimeType)) throw new DriveError("Google 문서 형식은 포털에서 수정할 수 없습니다. Google에서 여세요.");
  if (opts.version !== undefined && file.md5Checksum !== opts.version) {
    throw new DriveError("이 파일은 다른 곳에서 먼저 수정되었습니다.", 409, "conflict");
  }
  assertPrivateWrite(await drive.privateOwner(file), parsePrivateDoc(data.toString("utf-8")), { userId: ownerId, unprivate: opts.unprivate });
  return (await drive.upload(data, contentTypeOf(extOf(file.name)), {}, id)).md5Checksum ?? null;
}

/** Replaces a file's content and returns its new version. */
export async function writeDriveFile(ownerId: string, path: string, data: Buffer, opts: DriveWriteOptions = {}): Promise<string | null> {
  const { drive, target } = await locateItem(ownerId, path);
  return replaceContent(ownerId, drive, target, data, opts);
}

async function findByName(at: Located, name: string): Promise<DriveFile | undefined> {
  const escaped = name.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  // Drive compares names case-insensitively here.
  return (await at.drive.children(at.target, at.driveId, ` and name = '${escaped}'`)).find((f) => f.name === name);
}

/** Creates a file in `dir`. Drive itself allows duplicate names; this doesn't, unless `replace`
 * is set, which updates the existing file instead (uploads). Returns the file's path. */
export async function createDriveFile(ownerId: string, dir: string, rawName: string, data: Buffer, replace = false): Promise<string> {
  const name = checkName(rawName);
  const at = await locate(ownerId, dir);
  const existing = await findByName(at, name);
  if (existing) {
    if (!replace || existing.mimeType === FOLDER || existing.mimeType === SHORTCUT) throw new DriveError("같은 이름의 항목이 이미 있습니다.", 409);
    await replaceContent(ownerId, at.drive, existing.id, data, {});
    return `${dir}/${existing.id}`;
  }
  assertPrivateWrite(null, parsePrivateDoc(data.toString("utf-8")), { userId: ownerId });
  const file = await at.drive.upload(data, contentTypeOf(extOf(name)), { name, parents: [at.target] });
  return `${dir}/${file.id}`;
}

export async function createDriveFolder(ownerId: string, dir: string, rawName: string): Promise<string> {
  const name = checkName(rawName);
  const at = await locate(ownerId, dir);
  if (await findByName(at, name)) throw new DriveError("같은 이름의 항목이 이미 있습니다.", 409);
  return `${dir}/${(await at.drive.create(name, at.target, FOLDER)).id}`;
}

export async function renameDriveItem(ownerId: string, path: string, name: string): Promise<void> {
  const { drive, self } = await locateItem(ownerId, path);
  await drive.json(`files/${self}`, { fields: "id" }, { method: "PATCH", body: { name: checkName(name) } });
}

/** What a delete confirmation needs to name the item. */
export async function describeDriveItem(ownerId: string, path: string): Promise<{ name: string; isDir: boolean }> {
  const { drive, self } = await locateItem(ownerId, path);
  const file = await drive.file(self);
  return { name: file.name, isDir: file.mimeType === FOLDER };
}

export async function trashDriveItem(ownerId: string, path: string): Promise<void> {
  const { drive, self } = await locateItem(ownerId, path);
  await drive.json(`files/${self}`, { fields: "id" }, { method: "PATCH", body: { trashed: true } });
}

async function locatePair(ownerId: string, path: string, targetDir: string) {
  const [from, to] = await Promise.all([locateItem(ownerId, path), locate(ownerId, targetDir)]);
  if (from.drive.accountId !== to.drive.accountId) throw new DriveError("다른 Google 계정의 드라이브로는 이동하거나 복사할 수 없습니다. 다운로드한 뒤 업로드하세요.");
  return { from, to };
}

export async function moveDriveItem(ownerId: string, path: string, targetDir: string): Promise<void> {
  const { from, to } = await locatePair(ownerId, path, targetDir);
  const parents = (await from.drive.file(from.self)).parents ?? [];
  if (parents.includes(to.target)) return;
  await from.drive.json(`files/${from.self}`, { fields: "id", addParents: to.target, removeParents: parents.join(",") }, { method: "PATCH", body: {} });
}

/** Copies a file, or a folder with everything in it (the API can only copy single files). */
export async function copyDriveItem(ownerId: string, path: string, targetDir: string): Promise<void> {
  const { from, to } = await locatePair(ownerId, path, targetDir);
  const { drive } = from;
  const source = await drive.file(from.target);
  // Next to the original, "report.md" becomes "report 사본.md" so its type stays recognizable.
  const ext = source.mimeType === FOLDER ? "" : /\.[^.]+$/.exec(source.name)?.[0] ?? "";
  const name = source.parents?.includes(to.target) ? `${source.name.slice(0, source.name.length - ext.length)} 사본${ext}` : source.name;
  if (source.mimeType !== FOLDER) return void (await drive.copy(source.id, name, to.target));

  // Read the whole tree before creating anything, so copying into a subfolder can't recurse
  // forever and an oversized folder fails without leaving a partial copy.
  interface Node { file: DriveFile; children: Node[] }
  let count = 0;
  const read = async (file: DriveFile): Promise<Node> => {
    if (++count > MAX_COPY_ITEMS) throw new DriveError(`항목이 ${MAX_COPY_ITEMS}개를 넘는 폴더는 복사할 수 없습니다.`);
    const children: Node[] = [];
    if (file.mimeType === FOLDER) for (const c of await drive.children(file.id, from.driveId)) children.push(await read(c));
    return { file, children };
  };
  const write = async (node: Node, parentId: string, as: string): Promise<void> => {
    if (node.file.mimeType !== FOLDER) return void (await drive.copy(node.file.id, as, parentId));
    const folder = await drive.create(as, parentId, FOLDER);
    for (const c of node.children) await write(c, folder.id, c.file.name);
  };
  await write(await read(source), to.target, name);
}

// ---------- roots ----------

export async function listDriveRoots(ownerId: string) {
  return prisma.driveRoot.findMany({ where: { ownerId }, orderBy: { order: "asc" }, select: { id: true, ownerId: true, accountId: true, name: true, order: true } });
}

/** Folders to choose a root from: with no parent, 내 드라이브 plus the account's shared drives. */
export async function browseDriveFolders(ownerId: string, accountId: string, parentId?: string): Promise<{ id: string; name: string }[]> {
  const drive = new Drive(ownerId, accountId);
  if (!parentId) {
    const { drives } = await drive.json<{ drives?: { id: string; name: string }[] }>("drives", { pageSize: "100", fields: "drives(id,name)" });
    return [{ id: "root", name: "내 드라이브" }, ...(drives ?? []).map((d) => ({ id: d.id, name: `[공유 드라이브] ${d.name}` }))];
  }
  if (!SEGMENT.test(parentId)) throw new DriveError("잘못된 폴더입니다.");
  const parent = await drive.file(parentId);
  return (await drive.children(parent.id, parent.driveId ?? null, ` and mimeType = '${FOLDER}'`)).map((f) => ({ id: f.id, name: f.name }));
}

/** `folder` is a folder id, "root", or a link copied from Drive. */
export async function addDriveRoot(ownerId: string, accountId: string, folder: string, label?: string): Promise<{ id: string; name: string }> {
  const id = /\/folders\/([\w-]+)/.exec(folder)?.[1] ?? /[?&]id=([\w-]+)/.exec(folder)?.[1] ?? folder.trim();
  if (!/^[\w-]+$/.test(id)) throw new DriveError("폴더 링크 또는 ID를 확인하세요.");
  const drive = new Drive(ownerId, accountId);
  const file = await drive.file(id);
  if (file.mimeType !== FOLDER) throw new DriveError("폴더만 root로 추가할 수 있습니다.");
  if (await prisma.driveRoot.findFirst({ where: { ownerId, accountId, folderId: file.id }, select: { id: true } })) throw new DriveError("이미 추가된 폴더입니다.", 409);

  let name = label?.trim() || file.name;
  if (!label?.trim() && id === "root") name = "내 드라이브";
  else if (!label?.trim() && file.driveId === file.id) name = (await drive.json<{ name: string }>(`drives/${file.id}`, { fields: "name" })).name;
  const last = await prisma.driveRoot.findFirst({ where: { ownerId }, orderBy: { order: "desc" }, select: { order: true } });
  const root = await prisma.driveRoot.create({
    data: { ownerId, accountId, folderId: file.id, driveId: file.driveId ?? null, name: name.slice(0, 100), order: (last?.order ?? 0) + 1 },
  });
  return { id: root.id, name: root.name };
}

export async function renameDriveRoot(ownerId: string, id: string, name: string): Promise<void> {
  const trimmed = name.trim().slice(0, 100);
  if (trimmed) await prisma.driveRoot.updateMany({ where: { id, ownerId }, data: { name: trimmed } });
}

/** Saves the order of all roots; ids that aren't the user's are ignored. */
export async function orderDriveRoots(ownerId: string, ids: string[]): Promise<void> {
  await prisma.$transaction(ids.map((id, order) => prisma.driveRoot.updateMany({ where: { id, ownerId }, data: { order } })));
}

/** Takes the folder off the list. Nothing in Drive changes. */
export async function removeDriveRoot(ownerId: string, id: string): Promise<boolean> {
  return (await prisma.driveRoot.deleteMany({ where: { id, ownerId } })).count > 0;
}
