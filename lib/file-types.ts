/** File type rules shared by the server and the browser. */

const TEXT_EXT = new Set(["TXT", "CSV", "LOG", "JSON", "YML", "YAML", "TS", "JS", "PY", "SH"]);
const IMAGE_EXT = new Set(["PNG", "JPG", "JPEG", "GIF", "WEBP", "SVG"]);
/** Google's own formats, as named by lib/google-drive.ts. Previewed as an exported PDF. */
const GOOGLE_EXT = new Set(["GDOC", "GSHEET", "GSLIDE", "GDRAW"]);

export function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toUpperCase() : "";
}

export function previewKind(ext: string): "text" | "image" | "pdf" | "html" | "binary" {
  // "html" here means "rendered document view", not literally an .html file -- markdown gets
  // rendered to HTML the same way (see /share/[token]/raw) instead of shown as raw source.
  if (ext === "HTML" || ext === "MD") return "html";
  if (TEXT_EXT.has(ext)) return "text";
  if (IMAGE_EXT.has(ext)) return "image";
  if (ext === "PDF" || GOOGLE_EXT.has(ext)) return "pdf";
  return "binary";
}

const MIME: Record<string, string> = {
  PNG: "image/png",
  JPG: "image/jpeg",
  JPEG: "image/jpeg",
  GIF: "image/gif",
  WEBP: "image/webp",
  SVG: "image/svg+xml",
  PDF: "application/pdf",
  MD: "text/markdown; charset=utf-8",
  TXT: "text/plain; charset=utf-8",
  CSV: "text/csv; charset=utf-8",
  LOG: "text/plain; charset=utf-8",
  JSON: "application/json; charset=utf-8",
  YML: "text/yaml; charset=utf-8",
  YAML: "text/yaml; charset=utf-8",
  TS: "text/plain; charset=utf-8",
  JS: "text/plain; charset=utf-8",
  PY: "text/plain; charset=utf-8",
  SH: "text/plain; charset=utf-8",
};

export function contentTypeOf(ext: string): string {
  return MIME[ext] || "application/octet-stream";
}

/** Headers for serving a stored file from the portal's own origin. A file may have been written
 * by someone else (uploads, shared drives), so an SVG opened in its own tab must not be able to
 * run scripts with the viewer's session. Chrome's PDF viewer doesn't load inside a sandbox. */
export function fileHeaders(contentType: string, downloadName?: string): Record<string, string> {
  return {
    "Content-Type": downloadName ? "application/octet-stream" : contentType,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
    ...(contentType === "application/pdf" ? {} : { "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:" }),
    ...(downloadName ? { "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(downloadName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}` } : {}),
  };
}
