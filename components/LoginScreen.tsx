"use client";

import { Suspense, useActionState } from "react";
import { useSearchParams } from "next/navigation";
import { loginAction, type LoginState } from "@/app/actions/auth";
import { useTheme } from "@/lib/theme-context";

const LOGIN_STATS = [
  { k: "등록 스크립트", v: "4" },
  { k: "서비스 상태", v: "operational" },
];

const initialState: LoginState = {};

/** useSearchParams() opts the page out of static prerendering unless isolated behind its own
 * Suspense boundary -- kept in a tiny standalone component so the rest of the login page (the
 * common case, no ?next=) still prerenders. Only set when arriving via /oauth/authorize's
 * "please log in first" redirect (see app/oauth/authorize/page.tsx) -- loginAction validates
 * this is actually an /oauth/authorize path before honoring it, so a crafted ?next= elsewhere
 * can't be used as an open redirect. */
function NextField() {
  const next = useSearchParams().get("next") || "";
  return next ? <input type="hidden" name="next" value={next} /> : null;
}

const GOOGLE_ERRORS: Record<string, string> = {
  not_configured: "Google 로그인이 아직 설정되지 않았습니다.",
  not_allowed: "접근이 허용되지 않은 Google 계정입니다. 관리자에게 등록을 요청하세요.",
  cancelled: "Google 로그인이 취소되었습니다.",
  invalid_request: "로그인 요청이 만료되었습니다. 다시 시도하세요.",
  google_failed: "Google 로그인에 실패했습니다. 잠시 후 다시 시도하세요.",
};

function GoogleLogin({ next = "", error = "" }: { next?: string; error?: string }) {
  const message = Object.hasOwn(GOOGLE_ERRORS, error) ? GOOGLE_ERRORS[error] : "";
  return (
    <>
      <a
        href={`/api/auth/google/start${next ? `?next=${encodeURIComponent(next)}` : ""}`}
        style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 9, width: "100%", height: 39, border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--ink)", fontSize: 13.5, fontWeight: 600, textDecoration: "none" }}
      >
        <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.2C12.4 13.7 17.7 9.5 24 9.5z" />
          <path fill="#4285F4" d="M47 24.6c0-1.6-.2-3.1-.4-4.6H24v9h12.9c-.6 3-2.3 5.5-4.8 7.2l7.7 6C44.4 38 47 31.8 47 24.6z" />
          <path fill="#FBBC05" d="M10.5 28.6A14.5 14.5 0 019.8 24c0-1.6.3-3.2.7-4.6l-7.9-6.2A24 24 0 000 24c0 3.9.9 7.5 2.6 10.8z" />
          <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.4-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.2C6.5 42.6 14.6 48 24 48z" />
        </svg>
        Google로 로그인
      </a>
      {message && <div role="alert" style={{ marginTop: 12, fontSize: 12.5, color: "var(--err)" }}>{message}</div>}
    </>
  );
}

function GoogleLoginFromUrl() {
  const params = useSearchParams();
  return <GoogleLogin next={params.get("next") || ""} error={params.get("error") || ""} />;
}

export function LoginScreen() {
  const { theme } = useTheme();
  const [state, formAction, pending] = useActionState(loginAction, initialState);

  return (
    <div data-theme={theme} style={{ minHeight: "100vh", background: "var(--bg)", color: "var(--ink)", fontSize: 13.5 }}>
      <div className="login-grid" style={{ minHeight: "100vh", display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "48px 40px" }}>
          <form action={formAction} style={{ width: "100%", maxWidth: 336 }}>
            <Suspense fallback={null}>
              <NextField />
            </Suspense>
            <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 36 }}>
              <div
                style={{
                  width: 25,
                  height: 25,
                  borderRadius: 7,
                  background: "var(--accent)",
                  color: "var(--on-accent)",
                  display: "grid",
                  placeItems: "center",
                  fontWeight: 700,
                  fontSize: 12.5,
                }}
              >
                P
              </div>
              <div style={{ fontWeight: 600, letterSpacing: "-.01em" }}>Portal</div>
              <div
                style={{
                  fontFamily: "var(--font-mono), monospace",
                  fontSize: 10.5,
                  color: "var(--ink3)",
                  borderLeft: "1px solid var(--line)",
                  paddingLeft: 9,
                }}
              >
                v1.0.0
              </div>
            </div>
            <h1 style={{ margin: "0 0 6px", fontSize: 23, fontWeight: 600, letterSpacing: "-.02em" }}>로그인</h1>
            <p style={{ margin: "0 0 26px", color: "var(--ink3)", fontSize: 13 }}>계정으로 접속하세요.</p>
            <label style={{ display: "block", fontSize: 12, fontWeight: 500, color: "var(--ink2)", marginBottom: 6 }}>이메일</label>
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              style={{
                width: "100%",
                height: 38,
                padding: "0 11px",
                marginBottom: 14,
                border: "1px solid var(--line)",
                borderRadius: 8,
                background: "var(--panel)",
                color: "var(--ink)",
                fontSize: 13.5,
                outline: "none",
              }}
            />
            <label style={{ display: "block", fontSize: 12, fontWeight: 500, color: "var(--ink2)", marginBottom: 6 }}>비밀번호</label>
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
              style={{
                width: "100%",
                height: 38,
                padding: "0 11px",
                marginBottom: 12,
                border: "1px solid var(--line)",
                borderRadius: 8,
                background: "var(--panel)",
                color: "var(--ink)",
                fontSize: 13.5,
                outline: "none",
              }}
            />
            {state.error && (
              <div style={{ marginBottom: 12, fontSize: 12.5, color: "var(--err)" }}>{state.error}</div>
            )}
            <button
              type="submit"
              disabled={pending}
              style={{
                width: "100%",
                height: 39,
                border: 0,
                borderRadius: 8,
                background: "var(--accent)",
                color: "var(--on-accent)",
                fontSize: 13.5,
                fontWeight: 600,
                cursor: pending ? "default" : "pointer",
                opacity: pending ? 0.7 : 1,
              }}
            >
              {pending ? "로그인 중..." : "로그인"}
            </button>
            <div style={{ margin: "16px 0", textAlign: "center", fontSize: 11.5, color: "var(--ink3)" }}>또는</div>
            <Suspense fallback={<GoogleLogin />}>
              <GoogleLoginFromUrl />
            </Suspense>
          </form>
        </div>
        <div
          className="login-panel-right"
          style={{
            background: "var(--panel)",
            borderLeft: "1px solid var(--line)",
            padding: "48px 44px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: 24,
          }}
        >
          <div style={{ fontSize: 17, fontWeight: 500, lineHeight: 1.5, maxWidth: "28ch", letterSpacing: "-.01em" }}>
            업무·지식·반복 작업을 한 화면에서. 노트, 파일, 자동화 스크립트를 권한 단위로 관리합니다.
          </div>
          <div
            style={{
              display: "grid",
              gap: 1,
              background: "var(--line2)",
              border: "1px solid var(--line)",
              borderRadius: 10,
              overflow: "hidden",
              maxWidth: 360,
            }}
          >
            {LOGIN_STATS.map((s) => (
              <div
                key={s.k}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "11px 14px",
                  background: "var(--panel2)",
                }}
              >
                <span style={{ color: "var(--ink2)", fontSize: 12.5 }}>{s.k}</span>
                <span style={{ fontFamily: "var(--font-mono), monospace", fontSize: 12.5, fontWeight: 500 }}>{s.v}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
