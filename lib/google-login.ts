import "server-only";
import crypto from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";

/** "Google로 로그인" (OpenID Connect authorization code flow). Shares the OAuth client with the
 * Calendar integration (lib/google-calendar.ts) but asks only for identity scopes and never
 * stores Google's tokens. The Drive connection (lib/google-drive.ts) reuses the same flow with a
 * wider scope and keeps the tokens. */

export const GOOGLE_LOGIN_COOKIE = "google_login";
export const GOOGLE_LOGIN_COOKIE_PATH = "/api/auth/google";
export const GOOGLE_LOGIN_CALLBACK_PATH = "/api/auth/google/callback";

const jwks = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

function credentials(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** Per-attempt secrets, kept in an httpOnly cookie between start and callback. */
export interface LoginAttempt {
  state: string;
  nonce: string;
  verifier: string;
  next: string;
  /** Set when this isn't a login: the id of the logged-in admin to attach the account to. */
  link?: string;
}

export function loginCookieOptions() {
  return { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 600, path: GOOGLE_LOGIN_COOKIE_PATH } as const;
}

export function newLoginAttempt(next: string): LoginAttempt {
  const random = () => crypto.randomBytes(32).toString("base64url");
  return { state: random(), nonce: random(), verifier: random(), next };
}

export function parseLoginAttempt(raw: string | undefined): LoginAttempt | null {
  try {
    const v = JSON.parse(raw ?? "");
    return [v.state, v.nonce, v.verifier, v.next].every((x) => typeof x === "string") && v.state ? v : null;
  } catch {
    return null;
  }
}

/** Returns null when GOOGLE_CLIENT_ID/SECRET are not configured. */
export function buildLoginUrl(redirectUri: string, attempt: LoginAttempt, extra: Record<string, string> = {}): string | null {
  const creds = credentials();
  if (!creds) return null;
  const params = new URLSearchParams({
    client_id: creds.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: attempt.state,
    nonce: attempt.nonce,
    code_challenge: crypto.createHash("sha256").update(attempt.verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
    ...extra,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

export interface GoogleTokens {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
}

/** Exchanges the code and verifies the ID token's signature, issuer, audience, expiry and nonce. */
export async function exchangeCode(code: string, redirectUri: string, attempt: LoginAttempt): Promise<{ identity: GoogleIdentity; tokens: GoogleTokens }> {
  const creds = credentials();
  if (!creds) throw new Error("Google login is not configured");

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: attempt.verifier,
    }),
  });
  if (!res.ok) throw new Error(`Google token exchange failed (${res.status})`);
  const { id_token, ...tokens } = await res.json();

  const { payload } = await jwtVerify(id_token, jwks, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: creds.clientId,
    algorithms: ["RS256"],
    requiredClaims: ["exp"],
  });
  if (payload.nonce !== attempt.nonce) throw new Error("ID token nonce mismatch");
  if (!payload.sub || typeof payload.email !== "string") throw new Error("ID token is missing sub/email");

  return {
    identity: {
      sub: payload.sub,
      email: payload.email.toLowerCase(),
      emailVerified: payload.email_verified === true,
      name: typeof payload.name === "string" ? payload.name : null,
    },
    tokens,
  };
}
