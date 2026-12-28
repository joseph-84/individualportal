import { pageAccess } from "@/lib/guard";
import { accessLevel } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { recentFiles } from "@/lib/files";
import { PrivateTitle } from "@/components/PrivateToggle";
import { TodoCheckbox } from "@/components/TodoCheckbox";
import Link from "next/link";

const CHIP: Record<string, [string, string]> = {
  업무: ["var(--accent-soft)", "var(--accent)"],
  반복: ["var(--ok-soft)", "var(--ok)"],
  개인: ["var(--panel3)", "var(--ink2)"],
  마감: ["var(--err-soft)", "var(--err)"],
};
const RUN_DOT: Record<string, string> = { ok: "var(--ok)", running: "var(--accent)", err: "var(--err)" };
const RUN_BG: Record<string, string> = { ok: "var(--ok-soft)", running: "var(--accent-soft)", err: "var(--err-soft)" };
const RUN_FG: Record<string, string> = { ok: "var(--ok)", running: "var(--accent)", err: "var(--err)" };
const RUN_LABEL: Record<string, string> = { ok: "성공", running: "실행중", err: "실패" };
const OP_COLOR: [string, string] = ["var(--accent-soft)", "var(--accent)"];

export default async function DashboardPage() {
  const { user } = await pageAccess("dashboard");
  // Each widget follows the permission of the page it summarizes.
  const todosLevel = accessLevel(user, "todos");
  const showRuns = accessLevel(user, "automation") > 0;
  const showFiles = accessLevel(user, "files") > 0;

  const [todos, incompleteCount, runs, weekRuns, errRuns, files] = await Promise.all([
    todosLevel ? prisma.todo.findMany({ where: { ownerId: user.id, parentId: null }, orderBy: { order: "asc" }, take: 5 }) : [],
    todosLevel ? prisma.todo.count({ where: { ownerId: user.id, status: { not: "done" } } }) : 0,
    showRuns ? prisma.scriptRun.findMany({ orderBy: { startedAt: "desc" }, take: 5, include: { script: true } }) : [],
    showRuns ? prisma.scriptRun.count({ where: { startedAt: { gte: new Date(Date.now() - 7 * 86400000) } } }) : 0,
    showRuns ? prisma.scriptRun.findFirst({ where: { status: "err" }, orderBy: { startedAt: "desc" }, include: { script: true } }) : null,
    showFiles ? recentFiles(4) : [],
  ]);

  const doneCount = todos.filter((t) => t.status === "done").length;

  const kpis = [
    ...(todosLevel ? [{ label: "미완료 할일", value: String(incompleteCount) }] : []),
    ...(showRuns
      ? [
          { label: "이번 주 자동 실행", value: String(weekRuns) },
          { label: "최근 실패", value: errRuns ? errRuns.script.file : "없음" },
        ]
      : []),
  ];

  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px,1fr))", gap: 12, marginBottom: 12 }}>
        {kpis.map((k) => (
          <div key={k.label} style={{ background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 10, padding: "13px 15px" }}>
            <div style={{ fontSize: 11.5, color: "var(--ink3)", marginBottom: 7, whiteSpace: "nowrap" }}>{k.label}</div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 7 }}>
              <div style={{ fontFamily: "var(--font-mono), monospace", fontSize: 20, fontWeight: 600, letterSpacing: "-.03em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {k.value}
              </div>
            </div>
          </div>
        ))}
      </div>

      {!todosLevel && !showRuns && !showFiles && <div style={{ fontSize: 12.5, color: "var(--ink3)" }}>표시할 항목이 없습니다.</div>}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px,1fr))", gap: 12, alignItems: "start" }}>
        {todosLevel > 0 && <section style={{ background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 10, overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 9, padding: "12px 15px", borderBottom: "1px solid var(--line2)" }}>
            <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>오늘의 할일</div>
            <div style={{ fontFamily: "var(--font-mono), monospace", fontSize: 11, color: "var(--ink3)" }}>{doneCount}/{todos.length} 완료</div>
            <Link href="/todos" style={{ marginLeft: "auto", fontSize: 12 }}>
              전체 보기
            </Link>
          </div>
          {todos.length === 0 && <div style={{ padding: "20px 15px", fontSize: 12.5, color: "var(--ink3)" }}>등록된 할일이 없습니다.</div>}
          {todos.map((t) => {
            const [tagBg, tagFg] = CHIP[t.tag || "개인"] || CHIP.개인;
            return (
              <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 15px", borderBottom: "1px solid var(--line2)" }}>
                <TodoCheckbox id={t.id} done={t.status === "done"} canWrite={todosLevel === 2} />
                <div
                  style={{
                    flex: 1,
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontSize: 13,
                    color: t.status === "done" ? "var(--ink3)" : "var(--ink)",
                    textDecoration: t.status === "done" ? "line-through" : "none",
                  }}
                >
                  {t.privateData ? <PrivateTitle blob={t.privateData} fallback={t.title} /> : t.title}
                </div>
                {t.repeat && <span style={{ fontFamily: "var(--font-mono), monospace", fontSize: 10.5, color: "var(--ink3)" }}>↻{t.repeat}</span>}
                {t.tag && <span style={{ fontSize: 10.5, fontWeight: 500, padding: "2px 7px", borderRadius: 999, background: tagBg, color: tagFg }}>{t.tag}</span>}
              </div>
            );
          })}
        </section>}

        {showRuns && <section style={{ background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 10, overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", padding: "12px 15px", borderBottom: "1px solid var(--line2)" }}>
            <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>자동화 실행 상태</div>
            <Link href="/automation" style={{ marginLeft: "auto", fontSize: 12 }}>
              로그
            </Link>
          </div>
          {runs.length === 0 && <div style={{ padding: "20px 15px", fontSize: 12.5, color: "var(--ink3)" }}>아직 실행 이력이 없습니다.</div>}
          {runs.map((r) => (
            <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 15px", borderBottom: "1px solid var(--line2)" }}>
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: "50%",
                  flex: "none",
                  background: RUN_DOT[r.status] || "var(--ink3)",
                  animation: r.status === "running" ? "pulse 1.4s infinite" : "none",
                }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: "var(--font-mono), monospace", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {r.script.file}
                </div>
                <div style={{ fontSize: 11, color: "var(--ink3)" }}>{new Date(r.startedAt).toLocaleString("ko-KR")}</div>
              </div>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 500,
                  padding: "2px 7px",
                  borderRadius: 5,
                  background: RUN_BG[r.status] || "var(--panel3)",
                  color: RUN_FG[r.status] || "var(--ink2)",
                }}
              >
                {RUN_LABEL[r.status] || r.status}
              </span>
            </div>
          ))}
        </section>}

        {showFiles && <section style={{ background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 10, overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", padding: "12px 15px", borderBottom: "1px solid var(--line2)" }}>
            <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>최근 파일 변경</div>
            <Link href="/files" style={{ marginLeft: "auto", fontSize: 12 }}>
              브라우저
            </Link>
          </div>
          {files.length === 0 && <div style={{ padding: "20px 15px", fontSize: 12.5, color: "var(--ink3)" }}>동기화 폴더가 비어 있습니다.</div>}
          {files.map((f) => {
            const [bg, fg] = OP_COLOR;
            return (
              <div key={f.relPath} style={{ display: "flex", alignItems: "center", gap: 9, padding: "8px 15px", borderBottom: "1px solid var(--line2)" }}>
                <span style={{ fontSize: 9.5, fontWeight: 700, width: 32, textAlign: "center", padding: "2px 0", borderRadius: 4, background: bg, color: fg, flex: "none" }}>
                  {f.ext || "-"}
                </span>
                <span
                  style={{
                    fontFamily: "var(--font-mono), monospace",
                    fontSize: 11.5,
                    flex: 1,
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    color: "var(--ink2)",
                  }}
                >
                  {f.relPath}
                </span>
                <span style={{ fontSize: 11, color: "var(--ink3)", flex: "none" }}>{new Date(f.mtime).toLocaleDateString("ko-KR")}</span>
              </div>
            );
          })}
        </section>}
      </div>
    </>
  );
}
