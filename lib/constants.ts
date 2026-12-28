import type { PageDef } from "./types";

export const PAGES: PageDef[] = [
  { key: "dashboard", label: "대시보드", icon: "dash" },
  { key: "todos", label: "할일 · 일정", icon: "todo" },
  { key: "files", label: "파일 브라우저", icon: "file" },
  { key: "drive", label: "구글 드라이브", icon: "cloud" },
  { key: "favorites", label: "즐겨찾기", icon: "star" },
  { key: "notes", label: "메모", icon: "note" },
  { key: "automation", label: "자동화 스크립트", icon: "auto" },
  { key: "editor", label: "코드 에디터", icon: "code" },
  { key: "auditlog", label: "감사 로그", icon: "log" },
  { key: "users", label: "사용자 관리", icon: "users" },
];

// Utility 하위 메뉴 -- 공유 상태 없는 1회성 도구들(텍스트 비교 등). 새 유틸리티를
// 추가할 때는 이 배열에 항목만 추가하면 사이드바에 자동으로 나타난다.
export const UTILITY_PAGES: PageDef[] = [{ key: "textdiff", label: "Text Diff", icon: "diff" }];

export const TITLES: Record<string, [string, string]> = {
  dashboard: ["대시보드", "오늘의 업무 현황"],
  todos: ["할일 · 일정", "리스트 / 캘린더"],
  files: ["파일 브라우저", "동기화된 서버 폴더"],
  drive: ["구글 드라이브", "연결한 Google 계정의 드라이브"],
  favorites: ["즐겨찾기", "자주 찾는 문서·URL 모음"],
  notes: ["메모", "자유롭게 붙이고 떼는 메모"],
  automation: ["자동화 스크립트", "화이트리스트 등록 스크립트만 실행"],
  editor: ["코드 에디터", "스크립트 코드 편집"],
  auditlog: ["감사 로그", "계정·스크립트·파일 변경 이력"],
  settings: ["설정", "외부 서비스 연동"],
  users: ["사용자 관리", "Google 로그인 사용자와 페이지 권한"],
  account: ["내 계정", "로그인 정보와 세션"],
  textdiff: ["Text Diff", "두 텍스트를 줄 단위로 비교"],
};

export const ICONS: Record<string, string> = {
  dash: "M3 3h6v6H3zM11 3h6v4h-6zM11 9h6v8h-6zM3 11h6v6H3z",
  todo: "M4 3.5h12a1 1 0 011 1V16a1 1 0 01-1 1H4a1 1 0 01-1-1V4.5a1 1 0 011-1zM3 7.5h14M6.5 11l1.6 1.6L11.5 9",
  file: "M2.5 5.5A1.5 1.5 0 014 4h3l1.6 2H16a1.5 1.5 0 011.5 1.5v7A1.5 1.5 0 0116 16H4a1.5 1.5 0 01-1.5-1.5z",
  cloud: "M6 15.5a3.5 3.5 0 01-.4-7A4.7 4.7 0 0114.6 7.6 3.9 3.9 0 0114 15.5z",
  star: "M10 2.7l2.2 4.6 5 .7-3.6 3.6.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.6 5-.7z",
  note: "M4 4h8.5L16 7.5V15a1 1 0 01-1 1H4a1 1 0 01-1-1V5a1 1 0 011-1zM12.5 4v3.5H16M5.5 15.5l1.8-1.8a1 1 0 011.4 0l1.3 1.3",
  auto: "M11 2.5L4.5 11.5H9L8.5 17.5L15.5 8.5H10.6z",
  code: "M7 5.5L3 10l4 4.5M13 5.5L17 10l-4 4.5M11.5 3.5l-3 13",
  log: "M4 3h9l3 3v11a1 1 0 01-1 1H4a1 1 0 01-1-1V4a1 1 0 011-1zM12.5 3v3.5H16M6.5 10.5h7M6.5 13.5h7M6.5 7.5h3",
  users: "M7.5 10a3 3 0 100-6 3 3 0 000 6zM2.5 16.5c0-3 2.2-4.5 5-4.5s5 1.5 5 4.5M13 4.3a3 3 0 010 5.4M14.5 12.3c1.9.5 3 1.9 3 4.2",
  diff: "M3 4h6v12H3zM11 4h6v12h-6zM5 7h2M5 10h2M5 13h1M13 7h2M13 10h1M13 13h2",
};
