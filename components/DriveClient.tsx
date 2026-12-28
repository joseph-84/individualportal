"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { FileEntry } from "@/lib/files";
import { addDriveRootAction, browseDriveFoldersAction, disconnectDriveAccountAction, orderDriveRootsAction, removeDriveRootAction, renameDriveRootAction } from "@/app/actions/drive";
import { FilesBrowser } from "./FilesBrowser";

interface Account {
  id: string;
  email: string;
  needsReconnect: boolean;
}

const button: React.CSSProperties = { height: 28, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 7, background: "var(--panel2)", color: "var(--ink2)", fontSize: 12, cursor: "pointer", whiteSpace: "nowrap" };
const primary: React.CSSProperties = { ...button, border: 0, background: "var(--accent)", color: "var(--on-accent)", fontWeight: 600 };
const link: React.CSSProperties = { ...button, display: "inline-flex", alignItems: "center", textDecoration: "none" };
const input: React.CSSProperties = { height: 30, minWidth: 0, padding: "0 9px", border: "1px solid var(--line)", borderRadius: 7, background: "var(--panel2)", color: "var(--ink)", fontSize: 12.5 };
const CONNECT_URL = "/api/drive/oauth/start";

export function DriveClient({ accounts, roots, canWrite, initialSelectedPath, error }: { accounts: Account[]; roots: FileEntry[]; canWrite: boolean; initialSelectedPath?: string; error?: string }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<"add" | "manage" | null>(null);
  const expired = accounts.filter((a) => a.needsReconnect);

  return (
    <div style={{ display: "grid", gap: 12 }}>
      {error && (
        <div role="alert" style={{ display: "flex", gap: 8, padding: "10px 14px", border: "1px solid var(--err)", borderRadius: 8, background: "var(--err-soft)", color: "var(--err)", fontSize: 12.5 }}>
          <span style={{ flex: 1 }}>{error}</span>
          <button onClick={() => router.replace("/drive")} aria-label="닫기" style={{ border: 0, background: "transparent", color: "var(--err)", cursor: "pointer" }}>
            ✕
          </button>
        </div>
      )}
      {expired.map((a) => (
        <div key={a.id} role="alert" style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 14px", borderRadius: 8, background: "var(--warn-soft)", color: "var(--warn)", fontSize: 12.5 }}>
          <span style={{ flex: 1 }}>{a.email} 계정의 연결이 만료되었습니다.</span>
          <a href={CONNECT_URL} style={link}>
            다시 연결
          </a>
        </div>
      ))}

      {accounts.length === 0 ? (
        <section style={{ background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 10, padding: "36px 20px", textAlign: "center" }}>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>연결된 Google 계정이 없습니다</div>
          <div style={{ fontSize: 12.5, color: "var(--ink3)", marginBottom: 16 }}>계정을 연결하면 내 드라이브가 표시됩니다. 여러 계정을 연결할 수 있고, 다른 포털 사용자에게는 보이지 않습니다.</div>
          <a href={CONNECT_URL} style={{ ...primary, display: "inline-flex", alignItems: "center", height: 32, textDecoration: "none" }}>
            Google 계정 연결
          </a>
        </section>
      ) : (
        <FilesBrowser
          sourceName="drive"
          initialEntries={roots}
          canWrite={canWrite}
          initialSelectedPath={initialSelectedPath}
          treeHeader={
            <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
              <button onClick={() => setDialog("add")} style={{ ...primary, flex: 1 }}>
                + root 추가
              </button>
              <button onClick={() => setDialog("manage")} style={button}>
                계정 · root 관리
              </button>
            </div>
          }
        />
      )}

      {dialog === "add" && <AddRootDialog accounts={accounts} onClose={() => setDialog(null)} />}
      {dialog === "manage" && <ManageDialog accounts={accounts} roots={roots} onClose={() => setDialog(null)} />}
    </div>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.35)", display: "grid", placeItems: "center", zIndex: 50 }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} style={{ width: 460, maxWidth: "92vw", maxHeight: "84vh", overflowY: "auto", background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 12, padding: 18, boxShadow: "0 16px 40px rgba(0,0,0,.25)" }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{title}</div>
          <button onClick={onClose} aria-label="닫기" style={{ marginLeft: "auto", border: 0, background: "transparent", color: "var(--ink3)", cursor: "pointer", fontSize: 14 }}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Pick a shared drive or folder by clicking through the account's folders, or paste a link. */
function AddRootDialog({ accounts, onClose }: { accounts: Account[]; onClose: () => void }) {
  const [accountId, setAccountId] = useState((accounts.find((a) => !a.needsReconnect) ?? accounts[0]).id);
  const [trail, setTrail] = useState<{ id: string; name: string }[]>([]);
  const [folders, setFolders] = useState<{ id: string; name: string }[] | null>(null);
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const here = trail[trail.length - 1];

  useEffect(() => {
    let stale = false;
    setFolders(null);
    setError(null);
    browseDriveFoldersAction(accountId, here?.id).then((res) => {
      if (stale) return;
      setFolders(res.folders ?? []);
      if (res.error) setError(res.error);
    });
    return () => {
      stale = true;
    };
  }, [accountId, here?.id]);

  const add = (folder: string) =>
    startTransition(async () => {
      const res = await addDriveRootAction(accountId, folder);
      if (res.error) setError(res.error);
      else onClose();
    });

  return (
    <Dialog title="root 추가" onClose={onClose}>
      {accounts.length > 1 && (
        <select aria-label="Google 계정" value={accountId} onChange={(e) => { setAccountId(e.target.value); setTrail([]); }} style={{ ...input, width: "100%", marginBottom: 10 }}>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.email}
            </option>
          ))}
        </select>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, fontSize: 12, marginBottom: 6 }}>
        {[{ id: "", name: "드라이브" }, ...trail].map((t, i) => (
          <button key={t.id} onClick={() => setTrail(trail.slice(0, i))} style={{ border: 0, padding: 0, background: "transparent", color: i === trail.length ? "var(--ink)" : "var(--accent)", cursor: "pointer", fontSize: 12 }}>
            {i > 0 && <span style={{ color: "var(--ink3)" }}>/ </span>}
            {t.name}
          </button>
        ))}
      </div>
      <div style={{ height: 230, overflowY: "auto", border: "1px solid var(--line)", borderRadius: 8, padding: 6, marginBottom: 10 }}>
        {folders === null && <div style={{ padding: 10, fontSize: 12, color: "var(--ink3)" }}>불러오는 중...</div>}
        {folders?.length === 0 && !error && <div style={{ padding: 10, fontSize: 12, color: "var(--ink3)" }}>하위 폴더가 없습니다.</div>}
        {folders?.map((f) => (
          <div key={f.id} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button onClick={() => setTrail([...trail, f])} style={{ flex: 1, minWidth: 0, padding: "6px 4px", border: 0, background: "transparent", color: "var(--ink2)", fontSize: 12.5, textAlign: "left", cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              📁 {f.name}
            </button>
            <button onClick={() => add(f.id)} disabled={pending} aria-label={`${f.name} root로 추가`} style={{ ...button, height: 24 }}>
              추가
            </button>
          </div>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (url.trim()) add(url); }} style={{ display: "flex", gap: 6 }}>
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="또는 Drive 폴더 링크 붙여넣기 (공유받은 폴더 등)" aria-label="폴더 링크" style={{ ...input, flex: 1 }} />
        <button type="submit" disabled={pending} style={{ ...primary, height: 30 }}>
          추가
        </button>
      </form>
      {error && <div role="alert" style={{ marginTop: 10, fontSize: 12, color: "var(--err)" }}>{error}</div>}
    </Dialog>
  );
}

function ManageDialog({ accounts, roots, onClose }: { accounts: Account[]; roots: FileEntry[]; onClose: () => void }) {
  const [pending, startTransition] = useTransition();

  const swap = (i: number, j: number) => {
    const ids = roots.map((r) => r.relPath);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    startTransition(() => orderDriveRootsAction(ids));
  };
  const rename = (r: FileEntry) => {
    const name = prompt("표시할 이름 (Drive의 폴더 이름은 바뀌지 않습니다)", r.name);
    if (name?.trim() && name !== r.name) startTransition(() => renameDriveRootAction(r.relPath, name));
  };
  const remove = (r: FileEntry) => {
    if (confirm(`"${r.name}"을(를) 목록에서 뺄까요? Drive의 폴더와 파일은 그대로 남습니다.`)) startTransition(() => removeDriveRootAction(r.relPath));
  };
  const disconnect = (a: Account) => {
    if (confirm(`${a.email} 연결을 해제할까요? 이 계정의 root가 모두 목록에서 빠집니다. Drive의 파일은 그대로 남습니다.`)) startTransition(() => disconnectDriveAccountAction(a.id));
  };

  const heading: React.CSSProperties = { fontSize: 11.5, fontWeight: 600, color: "var(--ink3)", margin: "0 0 6px" };
  const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 6, padding: "5px 0", fontSize: 12.5, color: "var(--ink2)" };
  const text: React.CSSProperties = { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
  const small: React.CSSProperties = { ...button, height: 24, padding: "0 8px" };

  return (
    <Dialog title="계정 · root 관리" onClose={onClose}>
      <h3 style={heading}>Google 계정</h3>
      {accounts.map((a) => (
        <div key={a.id} style={row}>
          <span style={text}>{a.email}</span>
          <button onClick={() => disconnect(a)} disabled={pending} aria-label={`${a.email} 연결 해제`} style={{ ...small, color: "var(--err)" }}>
            연결 해제
          </button>
        </div>
      ))}
      <a href={CONNECT_URL} style={{ ...link, margin: "6px 0 4px" }}>
        + 계정 추가
      </a>
      <p style={{ fontSize: 11.5, color: "var(--ink3)", margin: "4px 0 16px" }}>해제하면 포털에 저장된 토큰을 지웁니다. Google 쪽 권한까지 없애려면 Google 계정의 "서드 파티 앱 및 서비스"에서 삭제하세요. 이 포털의 Calendar 연동도 함께 끊깁니다.</p>

      <h3 style={heading}>root</h3>
      {roots.map((r, i) => (
        <div key={r.relPath} style={row}>
          <span style={text}>
            {r.name} <span style={{ color: "var(--ink3)", fontSize: 11 }}>{r.hint}</span>
          </span>
          <button onClick={() => swap(i, i - 1)} disabled={pending || i === 0} aria-label={`${r.name} 위로`} style={small}>
            ↑
          </button>
          <button onClick={() => swap(i, i + 1)} disabled={pending || i === roots.length - 1} aria-label={`${r.name} 아래로`} style={small}>
            ↓
          </button>
          <button onClick={() => rename(r)} disabled={pending} style={small}>
            이름
          </button>
          <button onClick={() => remove(r)} disabled={pending} aria-label={`${r.name} 빼기`} style={small}>
            빼기
          </button>
        </div>
      ))}
      {roots.length === 0 && <div style={{ fontSize: 12, color: "var(--ink3)" }}>root가 없습니다. "+ root 추가"로 내 드라이브나 폴더를 추가하세요.</div>}
    </Dialog>
  );
}
