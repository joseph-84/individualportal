import type { PageKey } from "./types";
import { PAGES, UTILITY_PAGES } from "./constants";
import { pageKeyToPath } from "./routing";

export type Role = "admin" | "member";
export type AccessLevel = 0 | 1 | 2; // 없음 / 읽기 / 읽기·쓰기

export interface Principal {
  role: Role;
  permissions: Partial<Record<PageKey, AccessLevel>>;
}

/** Pages a member can be granted. Everything else is admin-only: automation/editor run code on
 * the server (equivalent to admin), settings holds the admin's integrations, users manages
 * access itself. A new page is therefore admin-only until it is listed here. */
export const GRANTABLE_PAGES: { key: PageKey; maxLevel: 1 | 2 }[] = [
  { key: "dashboard", maxLevel: 1 },
  { key: "todos", maxLevel: 2 },
  { key: "files", maxLevel: 2 },
  { key: "drive", maxLevel: 2 },
  { key: "favorites", maxLevel: 2 },
  { key: "notes", maxLevel: 2 },
  { key: "auditlog", maxLevel: 1 },
  { key: "textdiff", maxLevel: 1 },
];

export function accessLevel(user: Principal, page: PageKey): AccessLevel {
  if (user.role === "admin") return 2;
  const grantable = GRANTABLE_PAGES.find((p) => p.key === page);
  if (!grantable) return 0;
  return Math.min(user.permissions[page] ?? 0, grantable.maxLevel) as AccessLevel;
}

/** Where to send a user who has no access to the page they asked for. /account needs no page
 * permission, so this can never bounce back into another denial. */
export function landingPath(user: Principal): string {
  const first = [...PAGES, ...UTILITY_PAGES].find((p) => accessLevel(user, p.key) > 0);
  return first ? pageKeyToPath(first.key) : "/account";
}
