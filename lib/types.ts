export type Theme = "light" | "dark";

export type PageKey =
  | "dashboard"
  | "todos"
  | "files"
  | "drive"
  | "favorites"
  | "notes"
  | "automation"
  | "editor"
  | "auditlog"
  | "settings"
  | "users"
  | "textdiff";

export interface PageDef {
  key: PageKey;
  label: string;
  icon: string;
  badge?: string;
}
