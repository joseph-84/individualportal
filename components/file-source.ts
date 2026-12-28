import type { FileEntry } from "@/lib/files";

/** Where a FilesBrowser's files live. Paths are opaque to the browser except that a parent is
 * everything before the last "/" and "" is the top of the tree. */

export class SourceError extends Error {
  constructor(message: string, readonly conflict = false) {
    super(message);
  }
}

export interface FileSource {
  topLabel: string;
  /** Whether files can be put at the top of the tree. */
  topWritable: boolean;
  /** Whether portal share links work for these files. */
  canShare: boolean;
  deleteNote: string;
  list(dir: string): Promise<FileEntry[]>;
  contentUrl(path: string, download?: boolean): string;
  viewUrl(path: string): string;
  mkdir(dir: string, name: string): Promise<void>;
  /** Returns the new file's path. */
  create(dir: string, name: string, content: string): Promise<string>;
  /** Returns the saved content's version, where the source has versions. */
  write(path: string, content: string, opts: { unprivate: boolean; version?: string }): Promise<string | undefined>;
  upload(dir: string, file: File): Promise<void>;
  remove(path: string): Promise<void>;
  rename(path: string, name: string): Promise<void>;
  move(path: string, targetDir: string): Promise<void>;
  copy(path: string, targetDir: string): Promise<void>;
}

export const parentOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const lastOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);

async function call(url: string, body?: unknown) {
  const init: RequestInit | undefined =
    body === undefined ? undefined : body instanceof FormData ? { method: "POST", body } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new SourceError(data.error || "작업을 완료할 수 없습니다.", data.conflict === true);
  return data;
}

function source(api: string, page: string) {
  return {
    list: async (dir: string): Promise<FileEntry[]> => (await call(`${api}?dir=${encodeURIComponent(dir)}`)).entries,
    contentUrl: (path: string, download = false) => `${api}/content?path=${encodeURIComponent(path)}${download ? "&download=1" : ""}`,
    viewUrl: (path: string) => `${page}/view?path=${encodeURIComponent(path)}`,
    upload: async (dir: string, file: File) => {
      const form = new FormData();
      form.set("dir", dir);
      form.set("file", file);
      await call(`${api}/upload`, form);
    },
    remove: async (path: string) => void (await call(api, { action: "delete", path })),
  };
}

const local: FileSource = {
  ...source("/api/files", "/files"),
  topLabel: "전체 파일",
  topWritable: true,
  canShare: true,
  deleteNote: "되돌릴 수 없습니다.",
  mkdir: async (dir, name) => void (await call("/api/files", { action: "mkdir", dir: join(dir, name) })),
  create: async (dir, name, content) => {
    const path = join(dir, name);
    await call("/api/files", { action: "write", path, content });
    return path;
  },
  write: async (path, content, { unprivate }) => void (await call("/api/files", { action: "write", path, content, unprivate })),
  rename: async (path, name) => void (await call("/api/files", { action: "rename", from: path, to: join(parentOf(path), name) })),
  move: async (path, targetDir) => void (await call("/api/files", { action: "rename", from: path, to: join(targetDir, lastOf(path)) })),
  copy: async (path, targetDir) => void (await call("/api/files", { action: "copy", from: path, to: join(targetDir, lastOf(path)) })),
};

const drive: FileSource = {
  ...source("/api/drive", "/drive"),
  topLabel: "구글 드라이브",
  topWritable: false,
  canShare: false,
  deleteNote: "Drive 휴지통으로 이동하며 30일 안에 Google에서 복원할 수 있습니다.",
  mkdir: async (dir, name) => void (await call("/api/drive", { action: "mkdir", dir, name })),
  create: async (dir, name, content) => (await call("/api/drive", { action: "create", dir, name, content })).path,
  write: async (path, content, { unprivate, version }) => (await call("/api/drive", { action: "write", path, content, unprivate, version })).version ?? undefined,
  rename: async (path, name) => void (await call("/api/drive", { action: "rename", path, name })),
  move: async (path, targetDir) => void (await call("/api/drive", { action: "move", path, to: targetDir })),
  copy: async (path, targetDir) => void (await call("/api/drive", { action: "copy", path, to: targetDir })),
};

/** Picked by name because a server component can't pass functions to the browser. */
export const FILE_SOURCES = { local, drive };
export type FileSourceName = keyof typeof FILE_SOURCES;
