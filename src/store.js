// Decision records live in Forge KVS, scoped to the installation. No external storage, no cost.
import { kvs, WhereConditions } from "@forge/kvs";

const PREFIX = "decision:";

export async function saveDecision(rec) {
  const id = `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const value = { ...rec, id, status: "active", createdAt: new Date().toISOString() };
  await kvs.set(PREFIX + id, value);
  return value;
}

export async function getDecision(id) {
  return (await kvs.get(PREFIX + id)) || null;
}

export async function markSuperseded(id, byId) {
  const d = await getDecision(id);
  if (!d) return false;
  await kvs.set(PREFIX + id, { ...d, status: "superseded", supersededBy: byId });
  return true;
}

export async function listDecisions(max = 300) {
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where("key", WhereConditions.beginsWith(PREFIX)).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    out.push(...page.results.map((r) => r.value));
    cursor = page.nextCursor;
  } while (cursor && out.length < max);
  return out;
}
