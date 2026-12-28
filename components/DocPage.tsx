import { parsePrivateDoc } from "@/lib/private-item";
import { renderNote } from "@/lib/markdown";
import { PrivateDocView } from "./PrivateDocView";

/** Read-only rendered page of a .md/.html document, for "새 창에서 보기". */
export function DocPage({ label, title, format, content }: { label: string; title: string; format: "md" | "html"; content: string }) {
  const privateDoc = parsePrivateDoc(content);
  return (
    <section style={{ background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 10, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 15px", borderBottom: "1px solid var(--line)" }}>
        <div style={{ fontFamily: "var(--font-mono), monospace", fontSize: 11.5, color: "var(--ink3)" }}>{label}</div>
      </div>
      <article style={{ padding: "26px 30px", maxWidth: format === "html" ? "none" : 780, overflowX: "auto" }}>
        <h1 style={{ margin: "0 0 16px", fontSize: 23, fontWeight: 600, letterSpacing: "-.02em" }}>{title}</h1>
        {privateDoc ? <PrivateDocView {...privateDoc} format={format} /> : <div className="wiki-content" style={{ color: "var(--ink2)", fontSize: 14, lineHeight: 1.75 }} dangerouslySetInnerHTML={{ __html: renderNote(content, format) }} />}
      </article>
    </section>
  );
}
