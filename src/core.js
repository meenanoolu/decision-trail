// Shared logic for the Rovo actions, the MCP tools and the issue panel.
// Everything that touches Jira or Confluence runs as the calling user, so results respect their permissions.
import api, { route } from "@forge/api";
import { listDecisions, saveDecision, markSuperseded, getDecision } from "./store.js";
import { workItemContext } from "./twg.js";
import { tokens, scoreDecision, adfToText, adfParagraphs, cleanKey, clip } from "./text.js";

const asUser = () => api.asUser();

// ---- Jira helpers -----------------------------------------------------------------------------

async function readIssue(key) {
  const res = await asUser().requestJira(route`/rest/api/3/issue/${key}?fields=summary,description,labels,status`);
  if (res.status === 404 || res.status === 403) return { error: `${key} does not exist or you cannot see it.` };
  if (!res.ok) return { error: `Could not read ${key} (${res.status}).` };
  const j = await res.json();
  return {
    issue: {
      key,
      id: j.id,
      summary: j.fields.summary || "",
      description: adfToText(j.fields.description).trim(),
      status: j.fields.status?.name || null,
    },
  };
}

// Per-call cache so one request never reads the same issue twice.
function issueReader() {
  const cache = new Map();
  return (key) => {
    if (!cache.has(key)) cache.set(key, readIssue(key));
    return cache.get(key);
  };
}

async function displayName() {
  const res = await asUser().requestJira(route`/rest/api/3/myself`);
  return res.ok ? (await res.json()).displayName : "unknown";
}

// ---- Search -----------------------------------------------------------------------------------

async function searchConfluence(toks, notes) {
  if (!toks.length) return [];
  const terms = toks.slice(0, 6).join(" ");
  const cql = `type = page AND (label = "decision" OR title ~ "decision" OR title ~ "ADR") AND text ~ "${terms}"`;
  const res = await asUser().requestConfluence(
    route`/wiki/rest/api/search?cql=${cql}&limit=5&excerpt=highlight`,
    { headers: { Accept: "application/json" } }
  );
  if (!res.ok) {
    notes.push(`Confluence could not be searched (${res.status})`);
    return [];
  }
  const j = await res.json();
  const base = j._links?.base || "";
  return (j.results || []).map((r) => ({
    title: String(r.title || r.content?.title || "").replace(/@@@(end)?hl@@@/g, ""),
    excerpt: String(r.excerpt || "").replace(/@@@(end)?hl@@@/g, "").slice(0, 300),
    url: r.url ? base + r.url : null,
    lastModified: r.lastModified || null,
  }));
}

async function searchJira(toks, excludeKey, notes) {
  if (!toks.length) return [];
  const terms = toks.slice(0, 6).join(" ");
  const jql = `labels = decision AND text ~ "${terms}"${excludeKey ? ` AND key != ${excludeKey}` : ""} ORDER BY updated DESC`;
  const res = await asUser().requestJira(route`/rest/api/3/search/jql?jql=${jql}&fields=summary,status&maxResults=5`);
  if (!res.ok) {
    notes.push(`Jira could not be searched (${res.status})`);
    return [];
  }
  const j = await res.json();
  return (j.issues || []).map((i) => ({ key: i.key, summary: i.fields?.summary, status: i.fields?.status?.name || null }));
}

// Recorded decisions ranked against the query. Linked decisions are dropped when the caller cannot see the
// work item they belong to, so the app store never leaks across Jira permissions.
async function rankRecorded(toks, { excludeKey, includeSuperseded = false, limit = 5 }, read) {
  const all = await listDecisions();
  const scored = all
    .filter((d) => includeSuperseded || d.status !== "superseded")
    .filter((d) => !excludeKey || d.issueKey !== excludeKey)
    .map((d) => ({ d, score: scoreDecision(d, toks) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit * 2);
  const visible = [];
  for (const x of scored) {
    if (x.d.issueKey) {
      const r = await read(x.d.issueKey);
      if (r.error) continue;
    }
    visible.push(x);
    if (visible.length >= limit) break;
  }
  return visible;
}

const publicDecision = ({ d, score }) => ({
  id: d.id,
  title: d.title,
  decision: d.decision,
  rationale: d.rationale,
  alternatives: d.alternatives || null,
  status: d.status,
  issueKey: d.issueKey || null,
  decidedBy: d.decidedBy,
  decidedAt: d.createdAt,
  relevance: score,
});

// ---- Public operations ------------------------------------------------------------------------

export async function findDecisions(ctx, { topic }) {
  const notes = [];
  const toks = tokens(topic);
  if (!toks.length) return { error: "Give me a topic with at least one meaningful word." };
  const read = issueReader();
  const [recorded, confluence, jira] = await Promise.all([
    rankRecorded(toks, { includeSuperseded: true }, read),
    searchConfluence(toks, notes),
    searchJira(toks, null, notes),
  ]);
  return { topic, recordedDecisions: recorded.map(publicDecision), confluencePages: confluence, jiraWorkItems: jira, notes };
}

export async function checkConflicts(ctx, { issueKey, proposal }) {
  const notes = [];
  const key = cleanKey(issueKey) || ctx.issueKey || "";
  const read = issueReader();
  let subject = { type: "proposal", text: clip(proposal, 1000) };
  if (key) {
    const r = await read(key);
    if (r.error) return { error: r.error };
    subject = {
      type: "work item",
      key,
      summary: r.issue.summary,
      status: r.issue.status,
      description: r.issue.description.slice(0, 1500),
      extra: clip(proposal, 1000) || undefined,
    };
  }
  const text = [subject.summary, subject.description, subject.text, subject.extra].filter(Boolean).join(" ");
  const toks = tokens(text);
  if (!toks.length) return { error: "I need a work item or a proposal with some detail to check." };

  const [recorded, confluence, jira] = await Promise.all([
    rankRecorded(toks, { excludeKey: key }, read),
    searchConfluence(toks, notes),
    searchJira(toks, key, notes),
  ]);

  // Enrich the top recorded decisions with Teamwork Graph context: goals and who discussed the linked work item.
  const enriched = [];
  for (const x of recorded.slice(0, 3)) {
    const out = publicDecision(x);
    if (x.d.issueKey) {
      const r = await read(x.d.issueKey);
      if (r.issue && ctx.cloudId) {
        const g = await workItemContext(ctx.cloudId, r.issue.id);
        out.linkedGoals = g.goals;
        out.discussedBy = g.discussedBy;
        notes.push(...g.notes);
      }
    }
    enriched.push(out);
  }
  const rest = recorded.slice(3).map(publicDecision);

  return {
    subject,
    candidateDecisions: [...enriched, ...rest],
    confluencePages: confluence,
    similarDecisionWorkItems: jira,
    guidance:
      "Candidates are ranked by keyword overlap and may be irrelevant. Judge each one against the subject before reporting a conflict.",
    notes: [...new Set(notes)],
  };
}

export async function recordDecision(ctx, input) {
  const title = clip(input.title, 120);
  const decision = clip(input.decision, 1000);
  const rationale = clip(input.rationale, 2000);
  if (!title || !decision || !rationale) return { error: "A decision needs a title, the decision itself and a rationale." };

  const key = cleanKey(input.issueKey) || ctx.issueKey || "";
  const notes = [];
  if (key) {
    const r = await readIssue(key);
    if (r.error) return { error: r.error };
  }
  if (input.supersedes && !(await getDecision(clip(input.supersedes, 40)))) {
    return { error: `No decision with id ${clip(input.supersedes, 40)} to supersede.` };
  }

  const decidedBy = await displayName();
  const tags = tokens(`${title} ${decision}`).slice(0, 12);
  const saved = await saveDecision({
    title,
    decision,
    rationale,
    alternatives: clip(input.alternatives, 1500) || null,
    issueKey: key || null,
    decidedBy,
    decidedById: ctx.accountId || null,
    tags,
    supersedes: input.supersedes ? clip(input.supersedes, 40) : null,
  });
  if (saved.supersedes) await markSuperseded(saved.supersedes, saved.id);

  if (key) {
    const lines = [
      `Decision recorded: ${title}`,
      `Decision: ${decision}`,
      `Why: ${rationale}`,
      ...(saved.alternatives ? [`Rejected: ${saved.alternatives}`] : []),
      `Decision id: ${saved.id}`,
    ];
    const c = await asUser().requestJira(route`/rest/api/3/issue/${key}/comment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ body: adfParagraphs(lines) }),
    });
    if (!c.ok) notes.push(`The decision was saved but the Jira comment failed (${c.status}).`);
    const l = await asUser().requestJira(route`/rest/api/3/issue/${key}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ update: { labels: [{ add: "decision" }] } }),
    });
    if (!l.ok) notes.push(`The "decision" label could not be added (${l.status}).`);
  }
  return { recorded: publicDecision({ d: saved, score: 0 }), notes };
}

// Data for the Jira issue panel: decisions that belong to this work item, and earlier ones that look related.
export async function panelData(ctx) {
  const key = ctx.issueKey;
  if (!key) return { error: "No work item in context." };
  const read = issueReader();
  const r = await read(key);
  if (r.error) return { error: r.error };
  const all = await listDecisions();
  const own = all.filter((d) => d.issueKey === key).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const toks = tokens(`${r.issue.summary} ${r.issue.description}`);
  const related = (await rankRecorded(toks, { excludeKey: key, limit: 4 }, read)).filter((x) => x.score >= 2);
  return { key, own: own.map((d) => publicDecision({ d, score: 0 })), related: related.map(publicDecision) };
}
