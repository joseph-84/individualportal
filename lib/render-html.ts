/** Runs on the server and, for Private content the server can't read, in the browser. */
import { marked } from "marked";
import sanitizeHtml from "sanitize-html";

// Single-user portal: every note is authored and read by the same trusted account (and never
// shared externally — see README "파일 공유"), so we only strip what could actually execute
// (script, event-handler attributes, javascript: URLs) instead of a narrow tag/style allowlist.
// A tight allowlist here previously stripped most of the class/style-based formatting that AI-
// generated HTML notes rely on, so the 뷰어 (sanitized) looked far plainer than the 에디터
// live preview (rendered unsanitized) — this keeps the two visually consistent.
// Inline SVG diagrams show up often in AI-generated study-guide notes.
const SVG_TAGS = [
  "svg", "title", "desc", "defs", "marker", "path", "filter", "feDropShadow", "feGaussianBlur",
  "feOffset", "feMerge", "feMergeNode", "feColorMatrix", "feComponentTransfer", "feFuncA",
  "feFuncR", "feFuncG", "feFuncB", "rect", "text", "tspan", "line", "g", "polygon", "polyline",
  "circle", "ellipse", "use", "symbol", "clipPath", "linearGradient", "radialGradient", "stop",
  "pattern", "mask", "image",
];
const SVG_ATTRS = [
  "d", "viewBox", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "fill", "stroke",
  "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "transform", "points",
  "markerWidth", "markerHeight", "markerUnits", "orient", "refX", "refY", "gradientUnits",
  "gradientTransform", "offset", "stop-color", "stop-opacity", "stdDeviation", "in", "in2",
  "result", "dx", "dy", "patternUnits", "patternContentUnits", "preserveAspectRatio", "xmlns",
  "opacity", "fill-opacity", "stroke-opacity", "font-size", "font-family", "text-anchor",
  "dominant-baseline", "clip-path", "mask", "filter",
];

const SANITIZE_OPTS: sanitizeHtml.IOptions = {
  allowedTags: sanitizeHtml.defaults.allowedTags.concat([
    "h1",
    "h2",
    "img",
    "span",
    "div",
    "style",
    "font",
    "center",
    "figure",
    "figcaption",
    "details",
    "summary",
    "mark",
    "input", // Tiptap task-list checkboxes (todo descriptions)
    "label",
    ...SVG_TAGS,
  ]),
  // Acknowledges sanitize-html's warning about allowing <style> (CSS-only risk, no script
  // execution) — acceptable here since only the note's own trusted author ever views it.
  allowVulnerableTags: true,
  disallowedTagsMode: "discard",
  allowedAttributes: {
    "*": ["style", "class", "id", "title", "align", "valign", "colspan", "rowspan", "width", "height", "data-*", ...SVG_ATTRS],
    a: ["href", "name", "target", "rel"],
    img: ["src", "alt", "width", "height"],
    input: ["type", "checked", "disabled"],
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesByTag: { img: ["http", "https", "data"] },
  // Deliberately omit `allowedStyles`: sanitize-html only supports a "*" wildcard for the TAG
  // key, not the CSS property-name key within a tag's style map — `{"*":{"*":[/.*/]}}` (our
  // previous attempt at "allow any property") silently matches nothing and strips every inline
  // `style="..."` attribute. Omitting the option entirely disables property-level filtering and
  // keeps the whole style attribute, which is what we actually want here.
  //
  // The underlying parser also lowercases attribute names by default (fine for regular HTML,
  // but it silently strips camelCase SVG attributes like viewBox/markerWidth/preserveAspectRatio
  // since the lowercased name no longer matches the allowlist above) — preserve original case
  // so SVG diagrams keep their viewBox and scale/clip correctly instead of overflowing.
  parser: { lowerCaseAttributeNames: false },
};

export function renderMarkdown(source: string): string {
  const raw = marked.parse(source, { async: false }) as string;
  return sanitizeHtml(raw, SANITIZE_OPTS);
}

/** For notes stored as raw HTML: no markdown parsing, sanitize only. */
export function renderSanitizedHtml(source: string): string {
  return sanitizeHtml(source, SANITIZE_OPTS);
}

export function renderNote(content: string, format: string): string {
  return format === "html" ? renderSanitizedHtml(content) : renderMarkdown(content);
}
