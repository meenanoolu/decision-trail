// Pure text helpers. No Forge imports, so they can be unit tested with plain node.

const STOP = new Set(
  ("the and for with that this from have has had are was were will would should could can not but all any " +
    "our their they them you your out into over under about what when where which who why how use using used " +
    "need needs make makes made get gets new add adds").split(" ")
);

// Crude stemmer: enough to match "retries" with "retry" and "caching" with "cache".
function stem(w) {
  if (w.length > 5 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith("es")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s")) return w.slice(0, -1);
  return w;
}

export function tokens(text) {
  const words = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map(stem);
  return [...new Set(words)];
}

// Scores one decision record against query tokens. Title hits count 3, body hits 1.
// Divided by sqrt(query size) so long queries do not drown short ones.
export function scoreDecision(d, queryTokens) {
  if (!queryTokens.length) return 0;
  const title = new Set(tokens(d.title));
  const body = new Set(tokens(`${d.decision} ${d.rationale} ${d.alternatives || ""} ${(d.tags || []).join(" ")}`));
  let s = 0;
  for (const t of queryTokens) {
    if (title.has(t)) s += 3;
    else if (body.has(t)) s += 1;
  }
  return Math.round((s / Math.sqrt(queryTokens.length)) * 100) / 100;
}

// Flattens an Atlassian Document Format node to plain text.
export function adfToText(node) {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (node.type === "text") return node.text || "";
  const inner = Array.isArray(node.content) ? node.content.map(adfToText).join(node.type === "doc" ? "\n" : "") : "";
  return ["paragraph", "heading", "listItem", "bulletList", "orderedList"].includes(node.type) ? inner + "\n" : inner;
}

// Minimal ADF paragraphs for a Jira comment.
export function adfParagraphs(lines) {
  return {
    version: 1,
    type: "doc",
    content: lines.map((l) => ({ type: "paragraph", content: [{ type: "text", text: l }] })),
  };
}

export const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;

export function cleanKey(v) {
  const k = String(v || "").trim().toUpperCase();
  return ISSUE_KEY.test(k) ? k : "";
}

export function clip(v, n) {
  return String(v || "").trim().slice(0, n);
}
