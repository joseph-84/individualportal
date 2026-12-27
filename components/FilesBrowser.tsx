"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { formatPrivateDoc, parsePrivateDoc } from "@/lib/private-item";
import { PrivateToggle } from "./PrivateToggle";
import { UnlockPrompt } from "./PrivateDocView";
import { useVault } from "./VaultProvider";
import { ShareDialog } from "./ShareDialog";
import { MoveCopyDialog } from "./MoveCopyDialog";
import { DocEditor } from "./DocEditor";

interface FileEntry {
  name: string;
  relPath: string;
  isDir: boolean;
  size: number;
  mtime: string;
  ext: string;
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
  const draggableSelf = canWrite;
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
            <span style={{ fontSize: 11, opacity: 0.85, flex: "none" }}>📁</span>
          ) : (
            <span style={{ width: 18, height: 18, flex: "none", borderRadius: 4, display: "grid", placeItems: "center", fontSize: 7.5, fontWeight: 700, background: ib, color: ifg }}>
              {entry.ext || "-"}
            </span>
          )}
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span>
        </button>
        {canWrite && (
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
  initialDir,
  initialEntries,
  usedBytes,
  canWrite,
  initialSelectedPath,
}: {
  initialDir: string;
  initialEntries: FileEntry[];
  usedBytes: number;
  canWrite: boolean;
  initialSelectedPath?: string;
}) {
  const [dir, setDir] = useState(initialDir);
  const [dirCache, setDirCache] = useState<Record<string, FileEntry[]>>({ [initialDir]: initialEntries });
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

  const isDoc = selected && (selected.ext === "MD" || selected.ext === "HTML");

  const ensureLoaded = useCallback(async (path: string, force = false): Promise<FileEntry[]> => {
    let cached: FileEntry[] | undefined;
    setDirCache((prev) => {
      cached = prev[path];
      return prev;
    });
    if (!force && cached) return cached;
    const res = await fetch(`/api/files?dir=${encodeURIComponent(path)}`);
    const data = await res.json();
    const list: FileEntry[] = res.ok ? data.entries : [];
    setDirCache((prev) => ({ ...prev, [path]: list }));
    return list;
  }, []);

  /** Autosave flush: if the currently open doc has unsaved edits, save it before switching
   * away (tree click, folder navigation, closing the preview) -- otherwise those edits would
   * just be discarded by the state resets below, the exact "typed but never saved" bug this
   * was added to fix. */
  const flushIfDirty = async () => {
    if (selected && canWrite && docSource !== lastSavedSource) {
      await saveDoc();
    }
  };

  const loadPreview = async (entry: FileEntry) => {
    await flushIfDirty();
    setSelected(entry);
    setPreview(null);
    setDocSource("");
    setLastSavedSource("");
    setDocSavedAt(null);
    setDocPrivate(false);

    if (entry.ext === "MD" || entry.ext === "HTML") {
      const [renderRes, contentRes] = await Promise.all([
        fetch(`/api/files/render?path=${encodeURIComponent(entry.relPath)}`),
        fetch(`/api/files/content?path=${encodeURIComponent(entry.relPath)}`),
      ]);
      const text = contentRes.ok ? await contentRes.text() : null;
      const sealed = text === null ? null : parsePrivateDoc(text);
      if (sealed) {
        setDocPrivate(true);
        if (sealed.ownerId !== vault.userId) return setPreview({ kind: "private-other" });
        try {
          const source = await vault.decrypt<string>("doc", sealed.blob);
          const html = canWrite ? "" : (await import("@/lib/render-html")).renderNote(source, entry.ext === "HTML" ? "html" : "md");
          setDocSource(source);
          setLastSavedSource(source);
          setPreview({ kind: "doc", html });
        } catch {
          setPreview({ kind: "private-locked" });
        }
        return;
      }
      if (renderRes.ok) {
        const data = await renderRes.json();
        setPreview({ kind: "doc", html: data.html });
      }
      if (text !== null) {
        setDocSource(text);
        setLastSavedSource(text);
      }
      return;
    }

    const res = await fetch(`/api/files/content?path=${encodeURIComponent(entry.relPath)}`);
    const ct = res.headers.get("content-type") || "";
    if (ct.startsWith("image/")) setPreview({ kind: "image" });
    else if (ct.includes("pdf")) setPreview({ kind: "pdf" });
    else if (ct.startsWith("text/") || ct.includes("json")) {
      const text = await res.text();
      setPreview({ kind: "text", text: text.slice(0, 200_000) });
    } else setPreview({ kind: "binary" });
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
    ensureLoaded("", true).then(() => {
      if (initialSelectedPath) selectByPath(initialSelectedPath);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadDir = async (nextDir: string) => {
    await flushIfDirty();
    setLoading(true);
    setSelected(null);
    setPreview(null);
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
    if (!fileList || fileList.length === 0) return;
    for (const file of Array.from(fileList)) {
      const fd = new FormData();
      fd.set("dir", dir);
      fd.set("file", file);
      await fetch("/api/files/upload", { method: "POST", body: fd });
    }
    ensureLoaded(dir, true);
  };

  const mkdir = async () => {
    const name = prompt("새 폴더 이름");
    if (!name) return;
    await fetch("/api/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mkdir", dir: dir ? `${dir}/${name}` : name }),
    });
    ensureLoaded(dir, true);
  };

  const createDiskDoc = async (name: string, format: "md" | "html", isPrivate: boolean): Promise<string | void> => {
    const trimmed = name.trim();
    if (!trimmed) return "파일 이름을 입력하세요.";
    const path = dir ? `${dir}/${trimmed}.${format}` : `${trimmed}.${format}`;
    const template = format === "html" ? `<h1>${trimmed}</h1>\n<p></p>\n` : `# ${trimmed}\n\n`;
    const content = isPrivate ? formatPrivateDoc(vault.userId, await vault.encrypt("doc", template)) : template;
    const res = await fetch("/api/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "write", path, content }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return data.error || "만들 수 없습니다.";
    }
    setCreatingDoc(false);
    await ensureLoaded(dir, true);
    await selectByPath(path);
  };

  const deletePath = async (relPath: string, isDir: boolean) => {
    if (!confirm(`"${relPath}"${isDir ? " 폴더" : ""}를 삭제할까요? 되돌릴 수 없습니다.`)) return;
    await fetch("/api/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", path: relPath }),
    });
    if (selected?.relPath === relPath) {
      setSelected(null);
      setPreview(null);
    }
    const parent = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";
    ensureLoaded(parent, true);
    if (isDir && dir === relPath) loadDir(parent);
  };

  const renameSelected = async () => {
    if (!selected) return;
    const newName = prompt("새 이름", selected.name);
    if (!newName || newName === selected.name) return;
    const to = dir ? `${dir}/${newName}` : newName;
    const res = await fetch("/api/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "rename", from: selected.relPath, to }),
    });
    if (res.ok) {
      setSelected(null);
      setPreview(null);
      ensureLoaded(dir, true);
    } else {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "이름을 변경할 수 없습니다.");
    }
  };

  /** 트리에서 드래그&드롭으로 폴더에 끌어다 놓았을 때의 이동 -- 목적지가 이미 정확히 정해져
   * 있으므로(폴더/복사 선택 다이얼로그 없이) 바로 rename 액션을 호출한다. */
  const moveEntryTo = async (sourcePath: string, sourceIsDir: boolean, targetDir: string) => {
    const name = sourcePath.slice(sourcePath.lastIndexOf("/") + 1);
    const currentParent = sourcePath.includes("/") ? sourcePath.slice(0, sourcePath.lastIndexOf("/")) : "";
    if (sourceIsDir && (targetDir === sourcePath || targetDir.startsWith(sourcePath + "/"))) {
      alert("폴더를 자기 자신의 하위 폴더로 이동할 수 없습니다.");
      return;
    }

    const to = targetDir ? `${targetDir}/${name}` : name;
    if (to === sourcePath) return;

    const res = await fetch("/api/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "rename", from: sourcePath, to }),
    });
    if (res.ok) {
      ensureLoaded(currentParent, true);
      ensureLoaded(targetDir, true);
      if (selected?.relPath === sourcePath) {
        setSelected(null);
        setPreview(null);
      }
      if (sourceIsDir && (dir === sourcePath || dir.startsWith(sourcePath + "/"))) loadDir(targetDir);
    } else {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "이동할 수 없습니다.");
    }
  };

  const afterMoveCopy = (destDir: string) => {
    if (!movingCopying) return;
    const { relPath, isDir } = movingCopying;
    const parent = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";
    ensureLoaded(parent, true);
    if (destDir !== parent) ensureLoaded(destDir, true);
    if (selected?.relPath === relPath) {
      setSelected(null);
      setPreview(null);
    }
    if (isDir && (dir === relPath || dir.startsWith(relPath + "/"))) {
      loadDir(parent);
    }
  };

  /** `makePrivate` changes the document's Private state along with this save. */
  const saveDoc = async (makePrivate?: boolean) => {
    if (!selected) return;
    const contentToSave = docSource;
    const path = selected.relPath;
    const isPrivate = makePrivate ?? docPrivateRef.current;
    let content = contentToSave;
    if (isPrivate) {
      try {
        content = formatPrivateDoc(vault.userId, await vault.encrypt("doc", contentToSave));
      } catch {
        alert("비공개 문서가 잠겨 있어 저장하지 못했습니다. 문서를 다시 열어 잠금을 해제하세요.");
        return;
      }
    }
    if (makePrivate) docPrivateRef.current = true;
    setDocPending(true);
    const res = await fetch("/api/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "write", path, content, unprivate: makePrivate === false }),
    });
    setDocPending(false);
    if (res.ok) {
      setDocSavedAt(new Date().toLocaleTimeString("ko-KR"));
      setLastSavedSource(contentToSave);
      if (makePrivate !== undefined) setDocPrivate(makePrivate);
      if (isPrivate) return;
      const renderRes = await fetch(`/api/files/render?path=${encodeURIComponent(path)}`);
      if (renderRes.ok) {
        const data = await renderRes.json();
        setPreview((p) => (p ? { ...p, html: data.html } : p));
      }
    } else {
      docPrivateRef.current = docPrivate;
      const data = await res.json().catch(() => ({}));
      alert(data.error || "저장할 수 없습니다.");
    }
  };

  const togglePrivate = (next: boolean) => {
    const question = next
      ? "Private 문서로 바꿀까요? 다른 사용자는 볼 수 없게 되고, 이 문서의 공유 링크는 모두 취소됩니다."
      : "일반 문서로 바꿀까요? 파일 권한이 있는 사용자와 서버 관리자가 볼 수 있게 됩니다.";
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
  const docDirty = isDoc && docSource !== lastSavedSource;

  // Autosave: 1.2s after the user stops typing, save automatically so a save never depends on
  // remembering to click the button (see flushIfDirty above for the switch-away/close case,
  // and the beforeunload handler below for leaving the page).
  useEffect(() => {
    if (!isDoc || !canWrite || docSource === lastSavedSource) return;
    const t = setTimeout(() => {
      saveDoc();
    }, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docSource]);

  useEffect(() => {
    if (!docDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [docDirty]);

  const contentUrl = selected ? `/api/files/content?path=${encodeURIComponent(selected.relPath)}` : "";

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
        </div>
        <div
          onDragOver={(e) => {
            if (!canWrite) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
          }}
          onDragEnter={(e) => {
            if (!canWrite) return;
            e.preventDefault();
            setRootDragOver(true);
          }}
          onDragLeave={() => setRootDragOver(false)}
          onDrop={(e) => {
            if (!canWrite) return;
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
            <span>전체 파일</span>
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
        <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid var(--line2)", fontSize: 11.5, color: "var(--ink3)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 5 }}>
            <span>전체 사용량</span>
            <span style={{ fontFamily: "var(--font-mono), monospace" }}>{fmtSize(usedBytes)}</span>
          </div>
        </div>
      </aside>

      <section
        onDragOver={(e) => {
          if (!canWrite) return;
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
                {dir ? `/${dir}` : "/ (전체 파일)"}
              </div>
            </div>
            {canWrite && (
              <div style={{ display: "flex", gap: 6, padding: "8px 14px", borderBottom: "1px solid var(--line)" }}>
                <input ref={fileInput} type="file" multiple hidden onChange={(e) => upload(e.target.files)} />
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
            {creatingDoc && canWrite && (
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
              {isDoc && canWrite && docReady && (
                <>
                  <PrivateToggle checked={docPrivate} onChange={togglePrivate} disabled={docPending} hint={false} />
                  <span style={{ fontSize: 11.5, color: docPending ? "var(--ink3)" : docDirty ? "var(--warn)" : "var(--ink3)" }}>
                    {docPending ? "저장 중..." : docDirty ? "저장 안 됨" : docSavedAt ? `${docSavedAt} 저장됨` : `최종 수정 ${new Date(selected.mtime).toLocaleString("ko-KR")}`}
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
                  const url = isDoc ? `/files/view?path=${encodeURIComponent(selected.relPath)}` : contentUrl;
                  window.open(url, "_blank", "noopener,noreferrer");
                }}
                style={{ height: 27, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 6, background: "var(--panel2)", color: "var(--ink2)", fontSize: 11.5, cursor: "pointer" }}
              >
                ⤢ 새 창에서 보기
              </button>
              <a
                href={docPrivate ? "#" : `${contentUrl}&download=1`}
                onClick={(e) => {
                  if (!docPrivate) return;
                  e.preventDefault();
                  if (docReady) downloadPrivate();
                }}
                style={{ height: 27, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 6, background: "var(--panel2)", color: "var(--ink2)", fontSize: 11.5, display: "flex", alignItems: "center", textDecoration: "none" }}
              >
                ↓ 다운로드
              </a>
              {canWrite && !docPrivate && (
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
              <button onClick={async () => { await flushIfDirty(); setSelected(null); setPreview(null); }} style={{ height: 27, width: 27, border: 0, background: "transparent", color: "var(--ink3)", fontSize: 15, cursor: "pointer" }}>
                ✕
              </button>
            </div>
            {!preview && <div style={{ padding: 24, fontSize: 12.5, color: "var(--ink3)" }}>불러오는 중...</div>}
            {preview?.kind === "private-other" && <div style={{ padding: 30, fontSize: 12.5, color: "var(--ink3)", textAlign: "center" }}>🔒 다른 사용자의 비공개 문서입니다.</div>}
            {preview?.kind === "private-locked" && <UnlockPrompt onUnlock={async () => (await vault.requestUnlock()) && loadPreview(selected)} />}
            {preview?.kind === "doc" && (
              <DocEditor
                canWrite={canWrite}
                title={selected.name.replace(/\.(md|html)$/i, "")}
                format={selected.ext.toLowerCase()}
                html={preview.html || ""}
                source={docSource}
                onSourceChange={setDocSource}
              />
            )}
            {preview?.kind === "text" && (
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
              <div style={{ padding: 30, fontSize: 12.5, color: "var(--ink3)", textAlign: "center" }}>미리보기를 지원하지 않는 파일 형식입니다. 새 창에서 보기 또는 다운로드를 이용하세요.</div>
            )}
            {preview && (
              <div style={{ borderTop: "1px solid var(--line2)", padding: "12px 14px" }}>
                <div style={{ fontFamily: "var(--font-mono), monospace", fontSize: 10, fontWeight: 600, letterSpacing: ".1em", color: "var(--ink3)", marginBottom: 8 }}>
                  METADATA
                </div>
                {[
                  { k: "경로", v: `/${selected.relPath}` },
                  { k: "크기", v: fmtSize(selected.size) },
                  { k: "수정", v: new Date(selected.mtime).toLocaleString("ko-KR") },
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
        <MoveCopyDialog relPath={movingCopying.relPath} isDir={movingCopying.isDir} onClose={() => setMovingCopying(null)} onDone={afterMoveCopy} />
      )}
    </div>
  );
}
