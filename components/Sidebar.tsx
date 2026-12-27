"use client";

import { useRouter, usePathname } from "next/navigation";
import { PAGES, UTILITY_PAGES } from "@/lib/constants";
import type { PageDef, PageKey } from "@/lib/types";
import { pageKeyToPath, pathToPageKey } from "@/lib/routing";
import { logoutAction } from "@/app/actions/auth";
import { clearDeviceKeys } from "@/lib/vault-crypto";
import { useMobileNav } from "@/lib/mobile-nav-context";
import { Icon } from "./Icon";

function NavButton({ page, current, onClick }: { page: PageDef; current: string; onClick: () => void }) {
  const on = current === page.key;
  return (
    <button
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        width: "100%",
        padding: 8,
        border: 0,
        borderRadius: 7,
        background: on ? "var(--accent-soft)" : "transparent",
        color: on ? "var(--accent)" : "var(--ink2)",
        fontSize: 13,
        fontWeight: on ? 600 : 450,
        cursor: "pointer",
        textAlign: "left",
      }}
    >
      <span style={{ width: 16, height: 16, flex: "none", display: "grid", placeItems: "center", opacity: on ? 1 : 0.7 }}>
        <Icon name={page.icon} />
      </span>
      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{page.label}</span>
    </button>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        fontFamily: "var(--font-mono), monospace",
        fontSize: 10,
        fontWeight: 600,
        letterSpacing: ".12em",
        color: "var(--ink3)",
        padding: "8px 8px 5px",
      }}
    >
      {children}
    </div>
  );
}

export function Sidebar({ userName, allowedPages }: { userName: string; allowedPages: PageKey[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const current = pathToPageKey(pathname);
  const { open, close } = useMobileNav();
  const pages = PAGES.filter((p) => allowedPages.includes(p.key));
  const utilityPages = UTILITY_PAGES.filter((p) => allowedPages.includes(p.key));

  return (
    <>
      {open && <div className="app-sidebar-backdrop" onClick={close} />}
      <aside
        className="app-sidebar"
        data-open={open}
        style={{
          background: "var(--panel)",
          borderRight: "1px solid var(--line)",
          display: "flex",
          flexDirection: "column",
          padding: "12px 10px",
          gap: 3,
          position: "sticky",
          top: 0,
          height: "100vh",
        }}
      >
      <div style={{ display: "flex", alignItems: "center", gap: 9, padding: "5px 8px 14px" }}>
        <div
          style={{
            width: 23,
            height: 23,
            borderRadius: 6,
            background: "var(--accent)",
            color: "var(--on-accent)",
            display: "grid",
            placeItems: "center",
            fontWeight: 700,
            fontSize: 12,
          }}
        >
          P
        </div>
        <div style={{ fontWeight: 600, fontSize: 13.5, letterSpacing: "-.01em" }}>Portal</div>
        <button
          onClick={close}
          className="app-sidebar-close"
          aria-label="메뉴 닫기"
          style={{ marginLeft: "auto", width: 26, height: 26, border: 0, background: "transparent", color: "var(--ink3)", fontSize: 15, cursor: "pointer" }}
        >
          ✕
        </button>
      </div>
      <SectionLabel>WORKSPACE</SectionLabel>
      {pages.map((p) => (
        <NavButton key={p.key} page={p} current={current} onClick={() => router.push(pageKeyToPath(p.key))} />
      ))}
      {utilityPages.length > 0 && <SectionLabel>UTILITY</SectionLabel>}
      {utilityPages.map((p) => (
        <NavButton key={p.key} page={p} current={current} onClick={() => router.push(pageKeyToPath(p.key))} />
      ))}
      <div
        style={{
          marginTop: "auto",
          padding: "12px 8px 2px",
          borderTop: "1px solid var(--line2)",
          display: "flex",
          alignItems: "center",
          gap: 9,
        }}
      >
        <button
          onClick={() => router.push("/account")}
          title="내 계정"
          style={{ display: "flex", alignItems: "center", gap: 9, flex: 1, minWidth: 0, border: 0, background: "transparent", cursor: "pointer", textAlign: "left", padding: 0 }}
        >
          <div
            style={{
              width: 26,
              height: 26,
              borderRadius: "50%",
              background: "var(--panel3)",
              color: "var(--ink2)",
              display: "grid",
              placeItems: "center",
              fontSize: 10.5,
              fontWeight: 600,
              flex: "none",
            }}
          >
            {userName.slice(0, 2)}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 12.5, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{userName}</div>
          </div>
        </button>
        {allowedPages.includes("settings") && (
          <button
            onClick={() => router.push("/settings")}
            title="설정"
            style={{
              border: "1px solid var(--line)",
              background: current === "settings" ? "var(--accent-soft)" : "var(--panel2)",
              color: current === "settings" ? "var(--accent)" : "var(--ink3)",
              borderRadius: 6,
              width: 24,
              height: 24,
              cursor: "pointer",
              fontSize: 12,
              display: "grid",
              placeItems: "center",
              flex: "none",
            }}
          >
            ⚙
          </button>
        )}
        <form
          action={async () => {
            await clearDeviceKeys().catch(() => {});
            await logoutAction();
          }}
        >
          <button
            type="submit"
            title="로그아웃"
            style={{
              border: "1px solid var(--line)",
              background: "var(--panel2)",
              color: "var(--ink3)",
              borderRadius: 6,
              width: 24,
              height: 24,
              cursor: "pointer",
              fontSize: 11,
              display: "grid",
              placeItems: "center",
            }}
          >
            ⏻
          </button>
        </form>
      </div>
      </aside>
    </>
  );
}
