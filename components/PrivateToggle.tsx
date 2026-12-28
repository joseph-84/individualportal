"use client";

import { useMemo, useState } from "react";
import { usePrivateItems, useVault } from "./VaultProvider";

/** "Private" checkbox. Uncontrolled inside a form (submits `private=on`), or controlled through
 * `checked`/`onChange`. Checking it makes sure the vault is unlocked first. */
export function PrivateToggle({ defaultChecked = false, checked, onChange, disabled, hint = true }: { defaultChecked?: boolean; checked?: boolean; onChange?: (next: boolean) => void; disabled?: boolean; hint?: boolean }) {
  const vault = useVault();
  const [own, setOwn] = useState(defaultChecked);
  const on = checked ?? own;

  return (
    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--ink2)", cursor: "pointer" }}>
      <input
        type="checkbox"
        name="private"
        checked={on}
        disabled={disabled}
        onChange={async (e) => {
          const next = e.target.checked;
          if (next && !(await vault.requestUnlock())) return;
          setOwn(next);
          onChange?.(next);
        }}
      />
      <span style={{ whiteSpace: "nowrap" }}>🔒 Private</span>
      {hint && <span style={{ fontSize: 11, color: "var(--ink3)" }}>{on ? "서버 관리자도 볼 수 없습니다. 검색·Claude 연동에서 제외됩니다." : "체크하지 않으면 서버 관리자는 볼 수 있습니다."}</span>}
    </label>
  );
}

/** Replaces the readable `fields` of a form with their ciphertext when `private` is checked, so
 * plaintext never leaves the browser. Everything else (dates, status) passes through. */
export async function sealForm(
  vault: ReturnType<typeof useVault>,
  kind: "todo" | "favorite",
  form: FormData,
  read: (form: FormData) => Record<string, string | null>,
  opts: { wasPrivate?: boolean; forcePrivate?: boolean } = {}
): Promise<FormData> {
  const out = new FormData();
  const isPrivate = opts.forcePrivate || form.get("private") === "on";
  const values = isPrivate ? read(form) : {};
  form.forEach((v, k) => {
    if (k !== "private" && !(k in values)) out.append(k, v);
  });
  if (isPrivate) out.set("privateData", await vault.encrypt(kind, values));
  else if (opts.wasPrivate) out.set("unprivate", "1");
  return out;
}

/** Title of one Private todo inside a server-rendered list. */
export function PrivateTitle({ blob, fallback }: { blob: string; fallback: string }) {
  const items = useMemo(() => [{ privateData: blob, title: fallback }], [blob, fallback]);
  const [item] = usePrivateItems<(typeof items)[number], { title: string }>("todo", items);
  return <>{item.locked ? fallback : `🔒 ${item.title}`}</>;
}
