"use client";

import { useState, useRef, useEffect, useCallback, type ReactNode } from "react";
import type { FileEntry } from "@/lib/files";
import { previewKind } from "@/lib/file-types";
import { FILE_SOURCES, parentOf, SourceError, type FileSourceName } from "./file-source";
import { formatPrivateDoc, parsePrivateDoc } from "@/lib/private-item";
import { PrivateToggle } from "./PrivateToggle";
import { UnlockPrompt } from "./PrivateDocView";
import { useVault } from "./VaultProvider";
import { ShareDialog } from "./ShareDialog";
import { MoveCopyDialog } from "./MoveCopyDialog";
import { DocEditor } from "./DocEditor";

/** Bigger text files are shown cut off, so they can't be edited here. */
const MAX_TEXT_CHARS = 200_000;
const MAX_TEXT_BYTES = 5 * 1024 * 1024;

/** Decodes a text file so that saving it back changes nothing but the edit: a textarea can hold
 * neither a BOM nor CRLF, and text that isn't UTF-8 (an EUC-KR .csv) would be destroyed. */
function decodeText(bytes: ArrayBuffer): { text: string; bom: boolean; crlf: boolean; editable: boolean } {
  let raw: string;
  let editable = true;
  try {
    raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    raw = new TextDecoder("euc-kr").decode(bytes);
    editable = false;
  }
  const bom = raw.startsWith("\uFEFF");
  if (bom) raw = raw.slice(1);
  const crlf = raw.includes("\r\n");
  const text = raw.replace(/\r\n?/g, "\n");
  // Mixed line endings can't be restored either.
  if ((crlf ? text.replace(/\n/g, "\r\n") : text) !== raw) editable = false;
  return { text, bom, crlf, editable };
}

function ancestorsOf(p: string): string[] {
  if (!p) return [];
  const parts = p.split("/");
  const acc: string[] = [];
  let cur = "";
  for (let i = 0; i < parts.length - 1; i++) {
    cur = cur ? `${cur}/${parts[i]}` : parts[i];
    acc.push(cur);
  }
  return acc;
}

function matchesFilter(entry: FileEntry, query: string): boolean {
  if (!query) return true;
  return entry.name.toLowerCase().includes(query.toLowerCase());
}

const EXT_COLOR: Record<string, [string, string]> = {
  MD: ["var(--accent-soft)", "var(--accent)"],
  HTML: ["var(--accent-soft)", "var(--accent)"],
  PNG: ["var(--ok-soft)", "var(--ok)"],
  JPG: ["var(--ok-soft)", "var(--ok)"],
  PDF: ["var(--err-soft)", "var(--err)"],
  CSV: ["var(--warn-soft)", "var(--warn)"],
  XLS: ["var(--ok-soft)", "var(--ok)"],
  LOG: ["var(--panel3)", "var(--ink2)"],
};

function fmtSize(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Windows 탐색기 스타일 재귀 트리 -- 폴더와 파일이 같은 트리 안에 섞여 나온다(이전에는 폴더만
 * 트리에 있고 파일은 별도 플랫 목록 컬럼이었음). 지연 로딩(dirCache/ensureLoaded)은 그대로 -- 폴더를
 *펼칠 때만 그 폴더의 자식을 fetch한다. */
function TreeNode({
  path,
  name,
  entry,
  depth,
  dir,
  selectedPath,
  dirCache,
  expanded,
  filter,
  canWrite,
  onToggle,
  onSelectDir,
  onSelectFile,
  onDelete,
  onMoveCopy,
  onDropMove,
}: {
  path: string;
  name: string;
  entry: FileEntry;
  depth: number;
  dir: string;
  selectedPath?: string;
  dirCache: Record<string, FileEntry[]>;
  expanded: Set<string>;
  filter: string;
  canWrite: boolean;
  onToggle: (path: string) => void;
  onSelectDir: (path: string) => void;
  onSelectFile: (entry: FileEntry) => void;
  onDelete: (path: string, isDir: boolean) => void;
  onMoveCopy: (path: string, isDir: boolean) => void;
  onDropMove: (sourcePath: string, sourceIsDir: boolean, targetDir: string) => void;
}) {
  const isExpanded = expanded.has(path);
  const loaded = path in dirCache;
  const kids = entry.isDir ? (dirCache[path] || []).filter((e) => e.isDir || matchesFilter(e, filter)) : [];
  const isActiveDir = !entry.isDir ? false : dir === path;
  const isActiveFile = !entry.isDir && selectedPath === path;
  const [ib, ifg] = !entry.isDir ? EXT_COLOR[entry.ext] || ["var(--panel3)", "var(--ink2)"] : ["", ""];
  const [dragOver, setDragOver] = useState(false);
  const isRoot = entry.hint !== undefined; // a Google Drive root: only its contents can change
  const draggableSelf = canWrite && !isRoot;
  const isDropTarget = canWrite && entry.isDir;

  return (
    <div>
      <div
        draggable={draggableSelf}
        onDragStart={(e) => {
          if (!draggableSelf) return;
          e.dataTransfer.setData("application/x-fb-entry", JSON.stringify({ path, isDir: entry.isDir }));
          e.dataTransfer.effectAllowed = "move";
        }}
        onDragOver={(e) => {
          if (!isDropTarget) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        }}
        onDragEnter={(e) => {
          if (!isDropTarget) return;
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          if (!isDropTarget) return;
          e.preventDefault();
          setDragOver(false);
          const raw = e.dataTransfer.getData("application/x-fb-entry");
          if (!raw) return;
          const src = JSON.parse(raw) as { path: string; isDir: boolean };
          onDropMove(src.path, src.isDir, path);
        }}
        style={{
          display: "flex",
          alignItems: "center",
          borderRadius: 6,
          outline: dragOver ? "2px solid var(--accent)" : "none",
          outlineOffset: -1,
          background: dragOver ? "var(--accent-soft)" : isActiveDir || isActiveFile ? "var(--accent-soft)" : "transparent",
        }}
      >
        <button
          onClick={() => (entry.isDir ? onToggle(path) : undefined)}
          style={{ width: 18, height: 26, flex: "none", border: 0, background: "transparent", color: "var(--ink3)", cursor: entry.isDir ? "pointer" : "default", fontSize: 15, lineHeight: 1, marginLeft: depth * 13 }}
        >
          {!entry.isDir ? "" : loaded && kids.length === 0 ? "" : isExpanded ? "▾" : "▸"}
        </button>
        <button
          onClick={() => (entry.isDir ? onSelectDir(path) : onSelectFile(entry))}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            flex: 1,
            minWidth: 0,
            padding: "5px 6px 5px 0",
            border: 0,
            background: "transparent",
            color: isActiveDir ? "var(--accent)" : isActiveFile ? "var(--accent)" : "var(--ink2)",
            fontWeight: isActiveDir || isActiveFile ? 600 : 450,
            fontSize: 12.5,
            cursor: "pointer",
            textAlign: "left",
          }}
        >
          {entry.isDir ? (
            <span style={{ fontSize: 11, opacity: 0.85, flex: "none" }}>{isRoot ? "🗂" : "📁"}</span>
          ) : (
            <span style={{ width: 18, height: 18, flex: "none", borderRadius: 4, display: "grid", placeItems: "center", fontSize: 7.5, fontWeight: 700, background: ib, color: ifg }}>
              {entry.ext || "-"}
            </span>
          )}
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={entry.hint}>{name}</span>
          {entry.hint && <span style={{ flex: "none", maxWidth: 80, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 10.5, fontWeight: 400, color: "var(--ink3)" }}>{entry.hint.split("@")[0]}</span>}
        </button>
        {canWrite && !isRoot && (
          <>
            <button
              onClick={() => onMoveCopy(path, entry.isDir)}
              title={entry.isDir ? "폴더 이동/복사" : "이동/복사"}
              style={{ flex: "none", width: 18, height: 20, border: 0, background: "transparent", color: "var(--ink3)", cursor: "pointer", fontSize: 10.5 }}
            >
              ⇄
            </button>
            <button
              onClick={() => onDelete(path, entry.isDir)}
              title={entry.isDir ? "폴더 삭제" : "삭제"}
              style={{ flex: "none", width: 18, height: 20, border: 0, background: "transparent", color: "var(--ink3)", cursor: "pointer", fontSize: 11 }}
            >
              ✕
            </button>
          </>
        )}
      </div>
      {entry.isDir &&
        isExpanded &&
        kids.map((k) => (
          <TreeNode
            key={k.relPath}
            path={k.relPath}
            name={k.name}
            entry={k}
            depth={depth + 1}
            dir={dir}
            selectedPath={selectedPath}
            dirCache={dirCache}
            expanded={expanded}
            filter={filter}
            canWrite={canWrite}
            onToggle={onToggle}
            onSelectDir={onSelectDir}
            onSelectFile={onSelectFile}
            onDelete={onDelete}
            onMoveCopy={onMoveCopy}
            onDropMove={onDropMove}
          />
        ))}
    </div>
  );
}

/** 새 문서 만들기 -- 파일명/형식을 입력받아 새 .md/.html 파일을 만든다. */
function CreateDocForm({
  onCreateDisk,
  onDone,
}: {
  onCreateDisk: (name: string, format: "md" | "html", isPrivate: boolean) => Promise<string | void>;
  onDone: () => void;
}) {
  const [diskName, setDiskName] = useState("");
  const [diskFormat, setDiskFormat] = useState<"md" | "html">("md");
  const [isPrivate, setIsPrivate] = useState(false);
  const [diskPending, setDiskPending] = useState(false);
  const [diskError, setDiskError] = useState<string | null>(null);

  const submitDisk = async () => {
    setDiskError(null);
    setDiskPending(true);
    const err = await onCreateDisk(diskName, diskFormat, isPrivate);
    setDiskPending(false);
    if (err) setDiskError(err);
  };

  return (
    <div style={{ display: "grid", gap: 6, marginBottom: 10, padding: 8, border: "1px solid var(--line)", borderRadius: 7, background: "var(--panel2)" }}>
      <input
        value={diskName}
        onChange={(e) => setDiskName(e.target.value)}
        placeholder="파일 이름 (확장자 제외)"
        style={{ height: 26, padding: "0 8px", border: "1px solid var(--line)", borderRadius: 5, background: "var(--panel)", color: "var(--ink)", fontSize: 12 }}
      />
      <select value={diskFormat} onChange={(e) => setDiskFormat(e.target.value === "html" ? "html" : "md")} style={{ height: 26, border: "1px solid var(--line)", borderRadius: 5, background: "var(--panel)", color: "var(--ink)", fontSize: 12 }}>
        <option value="md">마크다운 (.md)</option>
        <option value="html">HTML (.html)</option>
      </select>
      <PrivateToggle checked={isPrivate} onChange={setIsPrivate} />
      {isPrivate && <div style={{ fontSize: 11, color: "var(--ink3)" }}>파일 이름은 암호화되지 않습니다.</div>}
      <div style={{ display: "flex", gap: 5 }}>
        <button type="button" onClick={submitDisk} disabled={diskPending} style={{ flex: 1, height: 26, border: 0, borderRadius: 5, background: "var(--accent)", color: "var(--on-accent)", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
          {diskPending ? "생성 중..." : "생성"}
        </button>
        <button type="button" onClick={onDone} style={{ height: 26, padding: "0 9px", border: "1px solid var(--line)", borderRadius: 5, background: "var(--panel)", color: "var(--ink2)", fontSize: 12, cursor: "pointer" }}>
          취소
        </button>
      </div>
      {diskError && <div style={{ fontSize: 11, color: "var(--err)" }}>{diskError}</div>}
    </div>
  );
}

export function FilesBrowser({
  sourceName = "local",
  initialEntries,
  usedBytes,
  canWrite,
  initialSelectedPath,
  treeHeader,
}: {
  sourceName?: FileSourceName;
  /** The top of the tree. Passing a new array replaces it without closing the open file. */
  initialEntries: FileEntry[];
  usedBytes?: number;
  canWrite: boolean;
  initialSelectedPath?: string;
  treeHeader?: ReactNode;
}) {
  const source = FILE_SOURCES[sourceName];
  const [dir, setDir] = useState("");
  const [dirCache, setDirCache] = useState<Record<string, FileEntry[]>>({ "": initialEntries });
  const [listError, setListError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set([""]));
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<FileEntry | null>(null);
  const [preview, setPreview] = useState<{ kind: string; text?: string; html?: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [dragOverUpload, setDragOverUpload] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [movingCopying, setMovingCopying] = useState<{ relPath: string; isDir: boolean } | null>(null);
  const [creatingDoc, setCreatingDoc] = useState(false);
  const [rootDragOver, setRootDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // 문서(.md/.html) 상태 -- 열면 항상 바로 편집 가능(RichDocEditor), 뷰어/에디터 모드 구분 없음.
  const [docSource, setDocSource] = useState("");
  const [lastSavedSource, setLastSavedSource] = useState("");
  // A ref as well as state: a pending autosave must see the current value, not the one from the
  // render that scheduled it, or it could send a just-made-Private document in plaintext.
  const [docPrivate, setDocPrivateState] = useState(false);
  const docPrivateRef = useRef(false);
  const setDocPrivate = (v: boolean) => {
    docPrivateRef.current = v;
    setDocPrivateState(v);
  };
  const vault = useVault();
  const [docPending, setDocPending] = useState(false);
  const [docSavedAt, setDocSavedAt] = useState<string | null>(null);

  // Plain text shares the save/autosave state above; these restore its original encoding.
  const textFormat = useRef({ bom: false, crlf: false });
  const [textEditable, setTextEditable] = useState(false);
  /** Version of the content being edited, for sources that detect outside changes. */
  const versionRef = useRef<string | undefined>(undefined);
  /** Saves run one at a time: each needs the version the previous one returned. */
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const [conflict, setConflict] = useState(false);
  /** Ignores a slow response that arrives after another file was opened. */
  const loadId = useRef(0);

  const isDoc = selected && (selected.ext === "MD" || selected.ext === "HTML");
  const canEdit = canWrite && !selected?.readOnly;
  const editable = canEdit && (preview?.kind === "doc" || (preview?.kind === "text" && textEditable));

  const ensureLoaded = useCallback(async (path: string, force = false): Promise<FileEntry[]> => {
    let cached: FileEntry[] | undefined;
    setDirCache((prev) => {
      cached = prev[path];
      return prev;
    });
    if (!force && cached) return cached;
    try {
      const list = await source.list(path);
      setListError(null);
      setDirCache((prev) => ({ ...prev, [path]: list }));
      return list;
    } catch (e) {
      setListError((e as Error).message);
      return [];
    }
  }, [source]);

  /** Autosave flush: if the currently open doc has unsaved edits, save it before switching
   * away (tree click, folder navigation, closing the preview) -- otherwise those edits would
   * just be discarded by the state resets below, the exact "typed but never saved" bug this
   * was added to fix. Returns false if it couldn't be saved and the user chose to stay. */
  const flushIfDirty = async (): Promise<boolean> => {
    if (!selected || !editable || docSource === lastSavedSource) return true;
    return (await saveDoc()) || confirm("저장하지 못한 변경이 있습니다. 버리고 닫을까요?");
  };

  const closeSelected = () => {
    loadId.current++;
    setSelected(null);
    setPreview(null);
  };

  const loadPreview = async (entry: FileEntry) => {
    if (!(await flushIfDirty())) return;
    const id = ++loadId.current;
    setSelected(entry);
    setPreview(null);
    setTextEditable(false);
    setConflict(false);
    versionRef.current = undefined;
    textFormat.current = { bom: false, crlf: false };
    setDocSource("");
    setLastSavedSource("");
    setDocSavedAt(null);
    setDocPrivate(false);

    const kind = previewKind(entry.ext);
    if (kind === "image" || kind === "pdf" || kind === "binary" || (kind === "text" && entry.size > MAX_TEXT_BYTES)) {
      setPreview({ kind: kind === "text" ? "binary" : kind });
      return;
    }

    const res = await fetch(source.contentUrl(entry.relPath));
    if (id !== loadId.current) return;
    if (!res.ok) {
      setPreview({ kind: "error", text: (await res.json().catch(() => ({}))).error || "파일을 읽을 수 없습니다." });
      return;
    }
    versionRef.current = res.headers.get("x-file-version") ?? undefined;
    const bytes = await res.arrayBuffer();
    if (id !== loadId.current) return;

    if (kind === "html") {
      const format = entry.ext === "HTML" ? "html" : "md";
      const readOnly = !canWrite || !!entry.readOnly;
      const show = async (source: string) => {
        const html = readOnly ? (await import("@/lib/render-html")).renderNote(source, format) : "";
        if (id !== loadId.current) return;
        setDocSource(source);
        setLastSavedSource(source);
        setPreview({ kind: "doc", html });
      };
      const text = new TextDecoder().decode(bytes);
      const sealed = parsePrivateDoc(text);
      if (sealed) {
        setDocPrivate(true);
        if (sealed.ownerId !== vault.userId) return setPreview({ kind: "private-other" });
        try {
          await show(await vault.decrypt<string>("doc", sealed.blob));
        } catch {
          if (id === loadId.current) setPreview({ kind: "private-locked" });
        }
        return;
      }
      await show(text);
      return;
    }

    const { text, bom, crlf, editable: roundTrips } = decodeText(bytes);
    const whole = text.length <= MAX_TEXT_CHARS;
    textFormat.current = { bom, crlf };
    setTextEditable(roundTrips && whole);
    setDocSource(text);
    setLastSavedSource(text);
    setPreview({ kind: "text", text: text.slice(0, MAX_TEXT_CHARS) });
  };

  const selectByPath = useCallback(
    async (path: string) => {
      const chain = ancestorsOf(path);
      const parent = chain.length ? chain[chain.length - 1] : "";
      const loadedChain = await Promise.all(chain.map((p) => ensureLoaded(p)));
      const parentEntries = parent ? loadedChain[loadedChain.length - 1] : await ensureLoaded("");
      const entry = parentEntries.find((e) => e.relPath === path);
      if (!entry) return;
      setExpanded((prev) => new Set([...prev, ...chain]));
      setDir(parent);
      await loadPreview(entry);
    },
    [ensureLoaded, loadPreview]
  );

  useEffect(() => {
    setDirCache((prev) => ({ ...prev, "": initialEntries }));
  }, [initialEntries]);

  useEffect(() => {
    if (initialSelectedPath) selectByPath(initialSelectedPath);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Re-reads every open folder, to pick up changes made outside the portal. */
  const refresh = () => Promise.all([...new Set([dir, ...expanded])].filter((p) => p in dirCache).map((p) => ensureLoaded(p, true)));

  /** Names instead of raw segments (Google Drive paths are made of ids). */
  const label = (path: string) => [...ancestorsOf(path), path].filter(Boolean).map((p) => dirCache[parentOf(p)]?.find((e) => e.relPath === p)?.name ?? p.slice(p.lastIndexOf("/") + 1)).join("/");
  const canPutHere = canWrite && (dir !== "" || source.topWritable) && !dirCache[parentOf(dir)]?.find((e) => e.relPath === dir)?.readOnly;
  const report = (e: unknown) => alert(e instanceof SourceError ? e.message : "작업을 완료할 수 없습니다.");

  const loadDir = async (nextDir: string) => {
    if (!(await flushIfDirty())) return;
    setLoading(true);
    closeSelected();
    await ensureLoaded(nextDir);
    setExpanded((prev) => new Set([...prev, ...ancestorsOf(nextDir), nextDir]));
    setDir(nextDir);
    setLoading(false);
  };

  const toggleExpand = (path: string) => {
    setExpanded((prev) => {
      const n = new Set(prev);
      if (n.has(path)) n.delete(path);
      else n.add(path);
      return n;
    });
    ensureLoaded(path);
  };

  const rootEntries = (dirCache[""] || []).filter((e) => matchesFilter(e, filter) || e.isDir);

  const upload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !canPutHere) return;
    const failed: string[] = [];
    setLoading(true);
    for (const file of Array.from(fileList)) {
      try {
        await source.upload(dir, file);
      } catch (e) {
        failed.push(`${file.name}: ${(e as Error).message}`);
      }
    }
    setLoading(false);
    ensureLoaded(dir, true);
    if (failed.length) alert(`업로드하지 못한 파일이 있습니다.\n${failed.join("\n")}`);
  };

  const mkdir = async () => {
    const name = prompt("새 폴더 이름");
    if (!name) return;
    await source.mkdir(dir, name).catch(report);
    ensureLoaded(dir, true);
  };

  const createDiskDoc = async (name: string, format: "md" | "html", isPrivate: boolean): Promise<string | void> => {
    const trimmed = name.trim();
    if (!trimmed) return "파일 이름을 입력하세요.";
    const fileName = `${trimmed}.${format}`;
    if ((await ensureLoaded(dir, true)).some((e) => e.name === fileName)) return "같은 이름의 파일이 이미 있습니다.";
    const template = format === "html" ? `<h1>${trimmed}</h1>\n<p></p>\n` : `# ${trimmed}\n\n`;
    const content = isPrivate ? formatPrivateDoc(vault.userId, await vault.encrypt("doc", template)) : template;
    let path: string;
    try {
      path = await source.create(dir, fileName, content);
    } catch (e) {
      return (e as Error).message;
    }
    setCreatingDoc(false);
    await ensureLoaded(dir, true);
    await selectByPath(path);
  };

  const deletePath = async (relPath: string, isDir: boolean) => {
    if (!confirm(`"${label(relPath)}"${isDir ? " 폴더" : ""}를 삭제할까요? ${source.deleteNote}`)) return;
    try {
      await source.remove(relPath);
    } catch (e) {
      return report(e);
    }
    if (selected?.relPath === relPath) closeSelected();
    const parent = parentOf(relPath);
    ensureLoaded(parent, true);
    if (isDir && dir === relPath) loadDir(parent);
  };

  const renameSelected = async () => {
    if (!selected) return;
    const newName = prompt("새 이름", selected.name);
    if (!newName || newName === selected.name || !(await flushIfDirty())) return;
    try {
      await source.rename(selected.relPath, newName);
    } catch (e) {
      return report(e);
    }
    closeSelected();
    ensureLoaded(parentOf(selected.relPath), true);
  };

  /** 트리에서 드래그&드롭으로 폴더에 끌어다 놓았을 때의 이동 -- 목적지가 이미 정확히 정해져
   * 있으므로(폴더/복사 선택 다이얼로그 없이) 바로 rename 액션을 호출한다. */
  const moveEntryTo = async (sourcePath: string, sourceIsDir: boolean, targetDir: string) => {
    const currentParent = parentOf(sourcePath);
    if (sourceIsDir && (targetDir === sourcePath || targetDir.startsWith(sourcePath + "/"))) {
      alert("폴더를 자기 자신의 하위 폴더로 이동할 수 없습니다.");
      return;
    }

    if (targetDir === currentParent) return;
    if (selected?.relPath === sourcePath && !(await flushIfDirty())) return;

    try {
      await source.move(sourcePath, targetDir);
    } catch (e) {
      return report(e);
    }
    ensureLoaded(currentParent, true);
    ensureLoaded(targetDir, true);
    if (selected?.relPath === sourcePath) closeSelected();
    if (sourceIsDir && (dir === sourcePath || dir.startsWith(sourcePath + "/"))) loadDir(targetDir);
  };

  const afterMoveCopy = (destDir: string) => {
    if (!movingCopying) return;
    const { relPath, isDir } = movingCopying;
    const parent = parentOf(relPath);
    ensureLoaded(parent, true);
    if (destDir !== parent) ensureLoaded(destDir, true);
    if (selected?.relPath === relPath) closeSelected();
    if (isDir && (dir === relPath || dir.startsWith(relPath + "/"))) {
      loadDir(parent);
    }
  };

  /** Saves the open file and reports whether it is now stored. `makePrivate` changes the
   * document's Private state along with this save. */
  const saveDoc = (makePrivate?: boolean): Promise<boolean> => {
    const run = saveQueue.current.then(() => saveNow(makePrivate));
    saveQueue.current = run.catch(() => {});
    return run;
  };

  const saveNow = async (makePrivate?: boolean): Promise<boolean> => {
    if (!selected) return false;
    const contentToSave = docSource;
    const path = selected.relPath;
    const isPrivate = makePrivate ?? docPrivateRef.current;
    const { bom, crlf } = textFormat.current;
    let content = (bom ? "\uFEFF" : "") + (crlf ? contentToSave.replace(/\n/g, "\r\n") : contentToSave);
    if (isPrivate) {
      try {
        content = formatPrivateDoc(vault.userId, await vault.encrypt("doc", contentToSave));
      } catch {
        alert("비공개 문서가 잠겨 있어 저장하지 못했습니다. 문서를 다시 열어 잠금을 해제하세요.");
        return false;
      }
    }
    if (makePrivate) docPrivateRef.current = true;
    setDocPending(true);
    const write = (version?: string) => source.write(path, content, { unprivate: makePrivate === false, version });
    try {
      try {
        versionRef.current = await write(versionRef.current);
      } catch (e) {
        if (!(e instanceof SourceError && e.conflict)) throw e;
        setConflict(true); // pauses autosave, so this is asked once and not on every pause in typing
        if (!confirm(`${e.message} 지금 내용으로 덮어쓸까요?\n취소하면 저장하지 않습니다. 최신 내용을 보려면 파일을 닫고 다시 여세요.`)) throw null;
        versionRef.current = await write();
      }
      setConflict(false);
      setDocSavedAt(new Date().toLocaleTimeString("ko-KR"));
      setLastSavedSource(contentToSave);
      if (makePrivate !== undefined) setDocPrivate(makePrivate);
      return true;
    } catch (e) {
      docPrivateRef.current = docPrivate;
      if (e) report(e);
      return false;
    } finally {
      setDocPending(false);
    }
  };

  const togglePrivate = (next: boolean) => {
    const question = next
      ? source.canShare
        ? "Private 문서로 바꿀까요? 다른 사용자는 볼 수 없게 되고, 이 문서의 공유 링크는 모두 취소됩니다."
        : "Private 문서로 바꿀까요? Google Drive에서도 내용을 볼 수 없고 이 포털에서만 열 수 있습니다. Drive의 이전 버전 기록에는 지금 내용이 한동안 남을 수 있습니다."
      : "일반 문서로 바꿀까요? 이 파일에 접근할 수 있는 사용자와 서버 관리자가 볼 수 있게 됩니다.";
    if (confirm(question)) void saveDoc(next);
  };

  const downloadPrivate = () => {
    if (!selected) return;
    const url = URL.createObjectURL(new Blob([docSource], { type: "application/octet-stream" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = selected.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const docReady = preview?.kind === "doc";
  const docDirty = editable && docSource !== lastSavedSource;

  // Autosave: 1.2s after the user stops typing, save automatically so a save never depends on
  // remembering to click the button (see flushIfDirty above for the switch-away/close case,
  // and the beforeunload handler below for leaving the page).
  useEffect(() => {
    if (!docDirty || conflict) return;
    const t = setTimeout(() => {
      saveDoc();
    }, 1200);
    // Also cancelled when the file is closed: a late save would bring back a deleted file.
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docSource, docDirty, conflict, selected]);

  useEffect(() => {
    if (!docDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [docDirty]);

  const contentUrl = selected ? source.contentUrl(selected.relPath) : "";

  return (
    <div
      className="fb-grid"
      style={{
        display: "grid",
        gridTemplateColumns: selected ? "260px minmax(0,1fr)" : "260px minmax(0,1fr)",
        gap: 12,
        alignItems: "start",
        overflowX: "auto",
      }}
    >
      <aside className="fb-tree" style={{ background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 10, padding: 10, position: "sticky", top: 70, maxHeight: "calc(100vh - 90px)", overflowY: "auto" }}>
        {treeHeader}
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              height: 28,
              padding: "0 9px",
              flex: 1,
              minWidth: 0,
              border: "1px solid var(--line)",
              borderRadius: 7,
              background: "var(--panel2)",
              color: "var(--ink3)",
              fontSize: 12,
            }}
          >
            <span>⌕</span>
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="펼친 폴더 안에서 찾기"
              style={{ border: 0, background: "transparent", outline: "none", color: "var(--ink)", fontSize: 12, width: "100%" }}
            />
          </div>
          <button onClick={refresh} title="새로고침" style={{ flex: "none", width: 28, height: 28, border: "1px solid var(--line)", borderRadius: 7, background: "var(--panel2)", color: "var(--ink3)", cursor: "pointer", fontSize: 13 }}>
            ↻
          </button>
        </div>
        {listError && <div role="alert" style={{ marginBottom: 8, padding: "7px 9px", borderRadius: 7, background: "var(--err-soft)", color: "var(--err)", fontSize: 11.5 }}>{listError}</div>}
        <div
          onDragOver={(e) => {
            if (!canWrite || !source.topWritable) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
          }}
          onDragEnter={(e) => {
            if (!canWrite || !source.topWritable) return;
            e.preventDefault();
            setRootDragOver(true);
          }}
          onDragLeave={() => setRootDragOver(false)}
          onDrop={(e) => {
            if (!canWrite || !source.topWritable) return;
            e.preventDefault();
            setRootDragOver(false);
            const raw = e.dataTransfer.getData("application/x-fb-entry");
            if (!raw) return;
            const src = JSON.parse(raw) as { path: string; isDir: boolean };
            moveEntryTo(src.path, src.isDir, "");
          }}
          style={{
            borderRadius: 6,
            outline: rootDragOver ? "2px solid var(--accent)" : "none",
            outlineOffset: -1,
            background: rootDragOver ? "var(--accent-soft)" : dir === "" ? "var(--accent-soft)" : "transparent",
            marginBottom: 2,
          }}
        >
          <button
            onClick={() => loadDir("")}
            style={{ display: "flex", alignItems: "center", gap: 6, width: "100%", padding: "5px 8px", border: 0, borderRadius: 6, background: "transparent", color: dir === "" ? "var(--accent)" : "var(--ink2)", fontWeight: dir === "" ? 600 : 450, fontSize: 12.5, cursor: "pointer", textAlign: "left" }}
          >
            <span style={{ fontSize: 11 }}>🗂</span>
            <span>{source.topLabel}</span>
          </button>
        </div>
        {rootEntries.map((f) => (
          <TreeNode
            key={f.relPath}
            path={f.relPath}
            name={f.name}
            entry={f}
            depth={0}
            dir={dir}
            selectedPath={selected?.relPath}
            dirCache={dirCache}
            expanded={expanded}
            filter={filter}
            canWrite={canWrite}
            onToggle={toggleExpand}
            onSelectDir={loadDir}
            onSelectFile={loadPreview}
            onDelete={(p, isDir) => deletePath(p, isDir)}
            onMoveCopy={(p, isDir) => setMovingCopying({ relPath: p, isDir })}
            onDropMove={moveEntryTo}
          />
        ))}
        {usedBytes !== undefined && <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid var(--line2)", fontSize: 11.5, color: "var(--ink3)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 5 }}>
            <span>전체 사용량</span>
            <span style={{ fontFamily: "var(--font-mono), monospace" }}>{fmtSize(usedBytes)}</span>
          </div>
        </div>}
      </aside>

      <section
        onDragOver={(e) => {
          if (!canPutHere) return;
          e.preventDefault();
          setDragOverUpload(true);
        }}
        onDragLeave={(e) => {
          if (!canWrite) return;
          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
          setDragOverUpload(false);
        }}
        onDrop={(e) => {
          if (!canWrite) return;
          e.preventDefault();
          setDragOverUpload(false);
          upload(e.dataTransfer.files);
        }}
        style={{
          background: "var(--panel)",
          border: dragOverUpload ? "2px dashed var(--accent)" : "1px solid var(--line)",
          borderRadius: 10,
          overflow: "hidden",
          position: "relative",
          minHeight: 200,
        }}
      >
        {dragOverUpload && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              zIndex: 10,
              background: "var(--accent-soft)",
              display: "grid",
              placeItems: "center",
              fontSize: 13,
              fontWeight: 600,
              color: "var(--accent)",
              pointerEvents: "none",
            }}
          >
            여기에 파일을 놓아 업로드
          </div>
        )}

        {!selected && (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", borderBottom: "1px solid var(--line)" }}>
              <div style={{ fontFamily: "var(--font-mono), monospace", fontSize: 11.5, color: "var(--ink3)", flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {dir ? `/${label(dir)}` : `/ (${source.topLabel})`}
              </div>
            </div>
            {canPutHere && (
              <div style={{ display: "flex", gap: 6, padding: "8px 14px", borderBottom: "1px solid var(--line)" }}>
                <input ref={fileInput} type="file" multiple hidden onChange={(e) => { void upload(e.target.files); }} />
                <button
                  onClick={() => fileInput.current?.click()}
                  style={{ height: 26, padding: "0 10px", border: 0, borderRadius: 6, background: "var(--accent)", color: "var(--on-accent)", fontSize: 11.5, fontWeight: 600, cursor: "pointer" }}
                >
                  ↑ 업로드
                </button>
                <button
                  onClick={() => setCreatingDoc((v) => !v)}
                  style={{ height: 26, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 6, background: "var(--panel2)", color: "var(--ink2)", fontSize: 11.5, cursor: "pointer" }}
                >
                  + 새 문서
                </button>
                <button onClick={mkdir} style={{ height: 26, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 6, background: "var(--panel2)", color: "var(--ink2)", fontSize: 11.5, cursor: "pointer" }}>
                  새 폴더
                </button>
              </div>
            )}
            {creatingDoc && canPutHere && (
              <div style={{ padding: "10px 14px 0" }}>
                <CreateDocForm onCreateDisk={createDiskDoc} onDone={() => setCreatingDoc(false)} />
              </div>
            )}
            {loading && <div style={{ padding: 20, fontSize: 12.5, color: "var(--ink3)" }}>불러오는 중...</div>}
            <div style={{ padding: 30, fontSize: 12.5, color: "var(--ink3)", textAlign: "center" }}>
              왼쪽 트리에서 폴더나 문서를 선택하세요.
            </div>
          </>
        )}

        {selected && (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", borderBottom: "1px solid var(--line)", flexWrap: "wrap" }}>
              <div title={selected.name} style={{ fontSize: 13, fontWeight: 600, flex: 1, minWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{selected.name}</div>
              {editable && (
                <>
                  {isDoc && <PrivateToggle checked={docPrivate} onChange={togglePrivate} disabled={docPending} hint={false} />}
                  <span style={{ fontSize: 11.5, color: docPending ? "var(--ink3)" : docDirty ? "var(--warn)" : "var(--ink3)" }}>
                    {docPending ? "저장 중..." : conflict ? "저장 안 됨 (다른 곳에서 수정됨)" : docDirty ? "저장 안 됨" : docSavedAt ? `${docSavedAt} 저장됨` : `최종 수정 ${new Date(selected.mtime).toLocaleString("ko-KR")}`}
                  </span>
                  <button
                    onClick={() => saveDoc()}
                    disabled={docPending}
                    style={{ height: 26, padding: "0 12px", border: 0, borderRadius: 6, background: "var(--accent)", color: "var(--on-accent)", fontSize: 12, fontWeight: 600, cursor: docPending ? "default" : "pointer", opacity: docPending ? 0.6 : 1 }}
                  >
                    저장
                  </button>
                </>
              )}
              <button
                onClick={() => {
                  const url = isDoc ? source.viewUrl(selected.relPath) : contentUrl;
                  window.open(url, "_blank", "noopener,noreferrer");
                }}
                style={{ height: 27, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 6, background: "var(--panel2)", color: "var(--ink2)", fontSize: 11.5, cursor: "pointer" }}
              >
                ⤢ 새 창에서 보기
              </button>
              {selected.link && (
                <a href={selected.link} target="_blank" rel="noopener noreferrer" style={{ height: 27, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 6, background: "var(--panel2)", color: "var(--ink2)", fontSize: 11.5, display: "flex", alignItems: "center", textDecoration: "none" }}>
                  Google에서 열기
                </a>
              )}
              <a
                href={docPrivate ? "#" : source.contentUrl(selected.relPath, true)}
                onClick={(e) => {
                  if (!docPrivate) return;
                  e.preventDefault();
                  if (docReady) downloadPrivate();
                }}
                style={{ height: 27, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 6, background: "var(--panel2)", color: "var(--ink2)", fontSize: 11.5, display: "flex", alignItems: "center", textDecoration: "none" }}
              >
                ↓ 다운로드
              </a>
              {canWrite && source.canShare && !docPrivate && (
                <button
                  onClick={() => setSharing(true)}
                  style={{ height: 27, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 6, background: "var(--panel2)", color: "var(--ink2)", fontSize: 11.5, cursor: "pointer" }}
                >
                  공유
                </button>
              )}
              {canWrite && (
                <>
                  <button
                    onClick={renameSelected}
                    style={{ height: 27, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 6, background: "var(--panel2)", color: "var(--ink2)", fontSize: 11.5, cursor: "pointer" }}
                  >
                    이름변경
                  </button>
                  <button
                    onClick={() => setMovingCopying({ relPath: selected.relPath, isDir: false })}
                    style={{ height: 27, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 6, background: "var(--panel2)", color: "var(--ink2)", fontSize: 11.5, cursor: "pointer" }}
                  >
                    이동/복사
                  </button>
                  <button
                    onClick={() => deletePath(selected.relPath, false)}
                    style={{ height: 27, padding: "0 10px", border: "1px solid var(--err)", borderRadius: 6, background: "var(--err-soft)", color: "var(--err)", fontSize: 11.5, cursor: "pointer" }}
                  >
                    삭제
                  </button>
                </>
              )}
              <button onClick={async () => { if (await flushIfDirty()) closeSelected(); }} style={{ height: 27, width: 27, border: 0, background: "transparent", color: "var(--ink3)", fontSize: 15, cursor: "pointer" }}>
                ✕
              </button>
            </div>
            {!preview && <div style={{ padding: 24, fontSize: 12.5, color: "var(--ink3)" }}>불러오는 중...</div>}
            {preview?.kind === "private-other" && <div style={{ padding: 30, fontSize: 12.5, color: "var(--ink3)", textAlign: "center" }}>🔒 다른 사용자의 비공개 문서입니다.</div>}
            {preview?.kind === "private-locked" && <UnlockPrompt onUnlock={async () => (await vault.requestUnlock()) && loadPreview(selected)} />}
            {preview?.kind === "doc" && (
              <DocEditor
                key={selected.relPath}
                canWrite={canEdit}
                title={selected.name.replace(/\.(md|html)$/i, "")}
                format={selected.ext.toLowerCase()}
                html={preview.html || ""}
                source={docSource}
                onSourceChange={setDocSource}
              />
            )}
            {preview?.kind === "error" && <div role="alert" style={{ padding: 30, fontSize: 12.5, color: "var(--err)", textAlign: "center" }}>{preview.text}</div>}
            {preview?.kind === "text" && editable && (
              <textarea
                value={docSource}
                onChange={(e) => setDocSource(e.target.value)}
                spellCheck={false}
                aria-label={selected.name}
                style={{ display: "block", width: "100%", height: "calc(100vh - 220px)", minHeight: 320, padding: "18px 22px", border: 0, outline: "none", resize: "none", background: "var(--panel)", color: "var(--ink2)", fontFamily: "var(--font-mono), monospace", fontSize: 13, lineHeight: 1.8 }}
              />
            )}
            {preview?.kind === "text" && canEdit && !textEditable && (
              <div style={{ padding: "8px 22px", fontSize: 11.5, color: "var(--ink3)", borderBottom: "1px solid var(--line2)" }}>
                {docSource.length > MAX_TEXT_CHARS ? "파일이 커서 앞부분만 표시하며, 여기서 수정할 수 없습니다." : "UTF-8이 아니거나 줄바꿈 형식이 섞여 있어, 원본이 손상되지 않도록 읽기 전용으로 엽니다."}
              </div>
            )}
            {preview?.kind === "text" && !editable && (
              <pre
                style={{
                  padding: "18px 22px",
                  margin: 0,
                  fontFamily: "var(--font-mono), monospace",
                  fontSize: 13,
                  lineHeight: 1.8,
                  height: "calc(100vh - 220px)",
                  minHeight: 320,
                  overflow: "auto",
                  color: "var(--ink2)",
                  whiteSpace: "pre-wrap",
                }}
              >
                {preview.text}
              </pre>
            )}
            {preview?.kind === "image" && (
              <div style={{ padding: 20, display: "flex", justifyContent: "center", alignItems: "center", height: "calc(100vh - 220px)", minHeight: 320, overflow: "auto" }}>
                <img src={contentUrl} alt={selected.name} style={{ maxWidth: "100%", maxHeight: "100%", borderRadius: 8, border: "1px solid var(--line)" }} />
              </div>
            )}
            {preview?.kind === "pdf" && <iframe src={contentUrl} style={{ width: "100%", height: "calc(100vh - 220px)", minHeight: 320, border: 0 }} />}
            {preview?.kind === "binary" && (
              <div style={{ padding: 30, fontSize: 12.5, color: "var(--ink3)", textAlign: "center" }}>미리보기를 지원하지 않는 파일입니다. {selected.link ? "Google에서 열거나 다운로드하세요." : "다운로드해서 여세요."}</div>
            )}
            {preview && (
              <div style={{ borderTop: "1px solid var(--line2)", padding: "12px 14px" }}>
                <div style={{ fontFamily: "var(--font-mono), monospace", fontSize: 10, fontWeight: 600, letterSpacing: ".1em", color: "var(--ink3)", marginBottom: 8 }}>
                  METADATA
                </div>
                {[
                  { k: "경로", v: `/${label(selected.relPath)}` },
                  { k: "크기", v: fmtSize(selected.size) },
                  { k: "수정", v: selected.mtime ? new Date(selected.mtime).toLocaleString("ko-KR") : "-" },
                ].map((m) => (
                  <div key={m.k} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "3px 0", fontSize: 12 }}>
                    <span style={{ color: "var(--ink3)" }}>{m.k}</span>
                    <span style={{ fontFamily: "var(--font-mono), monospace", color: "var(--ink2)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.v}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </section>
      {sharing && selected && <ShareDialog relPath={selected.relPath} onClose={() => setSharing(false)} />}
      {movingCopying && (
        <MoveCopyDialog source={source} label={`/${label(movingCopying.relPath)}`} relPath={movingCopying.relPath} isDir={movingCopying.isDir} onClose={() => setMovingCopying(null)} onDone={afterMoveCopy} />
      )}
    </div>
  );
}
