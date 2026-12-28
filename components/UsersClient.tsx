"use client";

import { useActionState, useState, useTransition } from "react";
import {
  createMemberAction,
  deleteUnusedMemberAction,
  setMemberActiveAction,
  setPagePermissionAction,
  type UserFormState,
} from "@/app/actions/users";
import { PAGES, UTILITY_PAGES } from "@/lib/constants";
import { GRANTABLE_PAGES } from "@/lib/permissions";

interface Member {
  id: string;
  email: string;
  name: string;
  active: boolean;
  linked: boolean;
  lastLoginAt: string | null;
  permissions: Record<string, number>;
}

const LEVEL_LABEL = ["없음", "읽기", "읽기·쓰기"];
const LABELS = Object.fromEntries([...PAGES, ...UTILITY_PAGES].map((p) => [p.key, p.label]));
const panel = { background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 10, padding: "16px 18px" } as const;
const smallButton = { height: 26, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 6, background: "var(--panel2)", color: "var(--ink2)", fontSize: 11.5, cursor: "pointer" } as const;
const initial: UserFormState = {};

function MemberCard({ user }: { user: Member }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const run = (fn: () => Promise<void>) =>
    startTransition(async () => {
      setError("");
      try {
        await fn();
      } catch {
        setError("변경하지 못했습니다. 새로고침 후 다시 시도하세요.");
      }
    });

  const status = !user.active
    ? "비활성"
    : !user.linked
      ? "첫 로그인 대기"
      : user.lastLoginAt
        ? `최근 로그인 ${new Date(user.lastLoginAt).toLocaleDateString("ko-KR")}`
        : "사용 중";

  return (
    <section style={{ ...panel, opacity: pending ? 0.7 : 1 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>{user.name}</div>
          <div style={{ fontSize: 12, color: "var(--ink3)" }}>{user.email}</div>
        </div>
        <span style={{ fontSize: 11.5, color: user.active ? "var(--ink3)" : "var(--err)" }}>{status}</span>
        <button disabled={pending} onClick={() => run(() => setMemberActiveAction(user.id, !user.active))} style={smallButton}>
          {user.active ? "비활성화" : "활성화"}
        </button>
        {!user.linked && (
          <button disabled={pending} onClick={() => run(() => deleteUnusedMemberAction(user.id))} style={{ ...smallButton, color: "var(--err)" }}>
            삭제
          </button>
        )}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: 8 }}>
        {GRANTABLE_PAGES.map(({ key, maxLevel }) => (
          <label key={key} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 12.5, color: "var(--ink2)" }}>
            {LABELS[key]}
            <select
              value={user.permissions[key] ?? 0}
              disabled={pending}
              onChange={(e) => {
                const level = Number(e.target.value);
                run(() => setPagePermissionAction(user.id, key, level));
              }}
              style={{ height: 28, border: "1px solid var(--line)", borderRadius: 6, background: "var(--panel2)", color: "var(--ink)", fontSize: 12 }}
            >
              {LEVEL_LABEL.slice(0, maxLevel + 1).map((label, level) => (
                <option key={level} value={level}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {error && <div style={{ marginTop: 10, fontSize: 12, color: "var(--err)" }}>{error}</div>}
    </section>
  );
}

export function UsersClient({ users }: { users: Member[] }) {
  const [state, formAction, pending] = useActionState(createMemberAction, initial);

  return (
    <div style={{ display: "grid", gap: 12, maxWidth: 820 }}>
      <section style={panel}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>사용자 추가</div>
        <div style={{ fontSize: 12, color: "var(--ink3)", marginBottom: 12 }}>
          등록한 이메일의 Google 계정만 로그인할 수 있습니다. 추가한 뒤 아래에서 페이지 권한을 정해 주세요. 파일과 감사 로그는 모든 사용자가 같은 내용을 봅니다.
        </div>
        <form action={formAction} style={{ display: "flex", gap: 8 }}>
          <input
            name="email"
            type="email"
            required
            placeholder="user@gmail.com"
            aria-label="Google 계정 이메일"
            style={{ flex: 1, minWidth: 0, height: 32, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 7, background: "var(--panel2)", color: "var(--ink)", fontSize: 12.5 }}
          />
          <button
            type="submit"
            disabled={pending}
            style={{ height: 32, padding: "0 14px", border: 0, borderRadius: 7, background: "var(--accent)", color: "var(--on-accent)", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}
          >
            추가
          </button>
        </form>
        {state.error && <div style={{ marginTop: 10, fontSize: 12, color: "var(--err)" }}>{state.error}</div>}
      </section>
      {users.length === 0 && <div style={{ fontSize: 12.5, color: "var(--ink3)", padding: "8px 2px" }}>등록된 사용자가 없습니다.</div>}
      {users.map((u) => (
        <MemberCard key={u.id} user={u} />
      ))}
    </div>
  );
}
