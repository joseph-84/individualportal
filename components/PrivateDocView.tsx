"use client";

import { useEffect, useState } from "react";
import { useHtmlRenderer, useVault } from "./VaultProvider";

/** Rendered view of a Private document, decrypted in the browser (see app/(portal)/files/view). */
export function PrivateDocView({ ownerId, blob, format }: { ownerId: string; blob: string; format: "md" | "html" }) {
  const vault = useVault();
  const mine = ownerId === vault.userId;
  const [source, setSource] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const renderer = useHtmlRenderer(source !== null);

  useEffect(() => {
    if (!mine || !vault.unlocked) return;
    vault.decrypt<string>("doc", blob).then(setSource, () => setFailed(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine, vault.unlocked, blob]);

  if (!mine) return <p>🔒 다른 사용자의 비공개 문서입니다.</p>;
  if (failed) return <p>🔒 문서를 복호화하지 못했습니다.</p>;
  if (!vault.unlocked) return <UnlockPrompt onUnlock={vault.requestUnlock} />;
  if (source === null || !renderer) return <p>불러오는 중...</p>;
  return <div className="wiki-content" style={{ color: "var(--ink2)", fontSize: 14, lineHeight: 1.75 }} dangerouslySetInnerHTML={{ __html: renderer.renderNote(source, format) }} />;
}

export function UnlockPrompt({ onUnlock }: { onUnlock: () => void }) {
  return (
    <div style={{ padding: 30, textAlign: "center", fontSize: 12.5, color: "var(--ink3)" }}>
      <div style={{ marginBottom: 10 }}>🔒 비공개 문서입니다.</div>
      <button onClick={onUnlock} style={{ height: 30, padding: "0 14px", border: 0, borderRadius: 7, background: "var(--accent)", color: "var(--on-accent)", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>
        잠금 해제
      </button>
    </div>
  );
}
