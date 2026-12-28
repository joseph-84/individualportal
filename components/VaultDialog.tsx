"use client";

import { useState } from "react";
import { createVaultAction, updateVaultPassphraseAction } from "@/app/actions/vault";
import { changePassphrase, createVault, saveDeviceKey, unlockVault, MIN_PASSPHRASE_LENGTH, type WrappedVault } from "@/lib/vault-crypto";

export type VaultDialogMode = "setup" | "unlock" | "change";

const TITLE = { setup: "Private 암호문구 만들기", unlock: "Private 잠금 해제", change: "Private 암호문구 변경" };
const inputStyle = { width: "100%", height: 34, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 7, background: "var(--panel2)", color: "var(--ink)", fontSize: 13 } as const;
const primary = { flex: 1, height: 34, border: 0, borderRadius: 7, background: "var(--accent)", color: "var(--on-accent)", fontSize: 12.5, fontWeight: 600, cursor: "pointer" } as const;
const secondary = { height: 34, padding: "0 14px", border: "1px solid var(--line)", borderRadius: 7, background: "var(--panel2)", color: "var(--ink2)", fontSize: 12.5, cursor: "pointer" } as const;

export function VaultDialog({ userId, mode: initialMode, vault, onClose }: { userId: string; mode: VaultDialogMode; vault: WrappedVault | null; onClose: (key: CryptoKey | null) => void }) {
  const [mode, setMode] = useState(initialMode);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<{ key: CryptoKey; recoveryKey: string } | null>(null);
  const [saved, setSaved] = useState(false);

  // Remembering the key on this device is a convenience; failing to must not block the user.
  const remember = (key: CryptoKey) => saveDeviceKey(userId, key).catch(() => {});

  const submit = async (fd: FormData): Promise<string | void> => {
    if (!globalThis.crypto?.subtle) return "이 기능은 https 주소로 접속했을 때만 사용할 수 있습니다.";
    const secret = String(fd.get("secret") || "");
    const next = String(fd.get("next") || "");
    if (mode !== "unlock") {
      if (next.length < MIN_PASSPHRASE_LENGTH) return `암호문구는 ${MIN_PASSPHRASE_LENGTH}자 이상이어야 합니다.`;
      if (next !== String(fd.get("confirm") || "")) return "암호문구 확인이 일치하지 않습니다.";
    }

    if (mode === "setup") {
      const result = await createVault(userId, next);
      const res = await createVaultAction(result.vault);
      if (res.error) return res.error;
      await remember(result.key);
      setCreated(result);
      return;
    }
    if (!vault) return "암호문구가 설정되어 있지 않습니다.";
    if (mode === "unlock") {
      const key = await unlockVault(userId, vault, secret);
      if (!key) return "암호문구가 올바르지 않습니다.";
      await remember(key);
      onClose(key);
      return;
    }
    const changed = await changePassphrase(userId, vault, secret, next);
    if (!changed) return "현재 암호문구 또는 복구 키가 올바르지 않습니다.";
    await updateVaultPassphraseAction(changed.wrapped);
    await remember(changed.key);
    onClose(changed.key);
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={TITLE[mode]} style={{ position: "fixed", inset: 0, zIndex: 2000, background: "rgba(0,0,0,.45)", display: "grid", placeItems: "center", padding: 20 }}>
      <div style={{ width: "100%", maxWidth: 420, maxHeight: "90vh", overflow: "auto", background: "var(--panel)", color: "var(--ink)", border: "1px solid var(--line)", borderRadius: 12, padding: 22 }}>
        <h2 style={{ fontSize: 15, fontWeight: 600, margin: "0 0 8px" }}>🔒 {created ? "복구 키를 보관하세요" : TITLE[mode]}</h2>

        {created ? (
          <div style={{ display: "grid", gap: 12 }}>
            <p style={{ margin: 0, fontSize: 12.5, color: "var(--ink2)" }}>
              암호문구를 잊었을 때 쓰는 유일한 방법이며 <strong>지금 한 번만</strong> 표시됩니다. 암호문구와 복구 키를 모두 잃으면 아무도 데이터를 복구할 수 없습니다.
            </p>
            <code data-testid="recovery-key" style={{ padding: "10px 12px", borderRadius: 8, background: "var(--panel3)", fontFamily: "var(--font-mono), monospace", fontSize: 12.5, wordBreak: "break-all", userSelect: "all" }}>
              {created.recoveryKey}
            </code>
            <label style={{ display: "flex", gap: 7, alignItems: "center", fontSize: 12.5 }}>
              <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
              안전한 곳에 보관했습니다
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" onClick={() => navigator.clipboard?.writeText(created.recoveryKey)} style={secondary}>
                복사
              </button>
              <button type="button" disabled={!saved} onClick={() => onClose(created.key)} style={{ ...primary, opacity: saved ? 1 : 0.5 }}>
                완료
              </button>
            </div>
          </div>
        ) : (
          <form
            key={mode}
            onSubmit={async (e) => {
              e.preventDefault();
              e.stopPropagation(); // the dialog can be opened from inside another form
              const fd = new FormData(e.currentTarget);
              setPending(true);
              setError("");
              try {
                setError((await submit(fd)) || "");
              } catch {
                setError("처리하지 못했습니다. 다시 시도하세요.");
              }
              setPending(false);
            }}
            style={{ display: "grid", gap: 10 }}
          >
            <p style={{ margin: 0, fontSize: 12.5, color: "var(--ink2)" }}>
              {mode === "setup" && "Private 항목은 이 암호문구로 브라우저에서 암호화되어 서버 관리자도 볼 수 없습니다. 기기마다 처음 한 번만 입력하면 됩니다. 로그인 비밀번호와 다르게 정하세요."}
              {mode === "unlock" && "이 기기에서 처음 한 번만 입력하면 됩니다."}
              {mode === "change" && "기존 Private 항목은 그대로 유지됩니다. 암호문구를 잊었다면 복구 키를 입력하세요."}
            </p>
            {mode !== "setup" && <input name="secret" type="password" required autoFocus autoComplete="off" placeholder={mode === "change" ? "현재 암호문구 또는 복구 키" : "암호문구"} style={inputStyle} />}
            {mode !== "unlock" && (
              <>
                <input name="next" type="password" required autoFocus={mode === "setup"} autoComplete="off" placeholder={`새 암호문구 (${MIN_PASSPHRASE_LENGTH}자 이상, 여러 단어 권장)`} style={inputStyle} />
                <input name="confirm" type="password" required autoComplete="off" placeholder="새 암호문구 확인" style={inputStyle} />
              </>
            )}
            {error && <div role="alert" style={{ fontSize: 12, color: "var(--err)" }}>{error}</div>}
            <div style={{ display: "flex", gap: 8 }}>
              <button type="submit" disabled={pending} style={{ ...primary, opacity: pending ? 0.6 : 1 }}>
                {pending ? "처리 중..." : mode === "unlock" ? "잠금 해제" : "저장"}
              </button>
              <button type="button" onClick={() => onClose(null)} style={secondary}>
                취소
              </button>
            </div>
            {mode === "unlock" && (
              <button type="button" onClick={() => { setError(""); setMode("change"); }} style={{ border: 0, background: "transparent", color: "var(--ink3)", fontSize: 12, cursor: "pointer", textAlign: "left", padding: 0 }}>
                암호문구를 잊었나요? 복구 키로 다시 설정
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
