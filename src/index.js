import Resolver from "@forge/resolver";
import * as core from "./core.js";

// Rovo and MCP callers put the user in payload.context. Issue-panel callers use the extension context.
const fromPayload = (p) => ({
  accountId: p?.context?.accountId || null,
  cloudId: p?.context?.cloudId || null,
  issueKey: p?.context?.jira?.issueKey || "",
});

// Never leak stack traces to the model. Log the detail, return a short error.
const guard = (name, fn) => async (payload) => {
  try {
    return await fn(payload);
  } catch (e) {
    console.error(JSON.stringify({ action: name, error: String(e?.message || e) }));
    return { error: "Something went wrong while reading team decisions. Try again in a moment." };
  }
};

export const findDecisions = guard("find-decisions", (p) => core.findDecisions(fromPayload(p), p));
export const checkConflicts = guard("check-conflicts", (p) => core.checkConflicts(fromPayload(p), p));
export const recordDecision = guard("record-decision", (p) => core.recordDecision(fromPayload(p), p));

const definitions = new Resolver();
const fromReq = (req) => ({
  accountId: req.context?.accountId || null,
  cloudId: req.context?.cloudId || null,
  issueKey: req.context?.extension?.issue?.key || "",
});

definitions.define("getPanel", guard("panel", (req) => core.panelData(fromReq(req))));
definitions.define("record", guard("panel-record", (req) => core.recordDecision(fromReq(req), req.payload || {})));

export const resolver = definitions.getDefinitions();
