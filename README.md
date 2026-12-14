# Decision Trail

Decision memory for software teams, built on Forge for Codegeist 2026.

Teams lose the reason behind decisions. Someone opens a ticket that quietly undoes a choice made six months ago, and nobody notices until it ships. Decision Trail records decisions with their rationale, and checks new work against them.

## What it does

- **Issue panel** in Jira: decisions recorded on this work item, a warning when earlier decisions look related, and a form to record a new one.
- **Rovo agent "Decision Trail"**: "Does this conflict with anything we decided?", "Why did we choose X?", "Record the decision we just made."
- **MCP server** (`rovo:mcp`): the same three tools for any MCP client.
- **Sources searched**: recorded decisions (Forge KVS), Confluence pages labelled `decision` or titled `decision`/`ADR`, Jira work items labelled `decision`.
- **Teamwork Graph**: for the top matching decisions, reads the linked work item's goals and the people who discussed it, so the answer says who to ask.
- **Permissions**: all Jira, Confluence and Graph reads run as the calling user. Decisions linked to a work item the user cannot see are dropped.

## Setup (once)

1. A Jira site with Rovo: start a Standard or Premium trial at atlassian.com. You must be org admin.
2. Install Node 22.23.4 or newer and the Forge CLI: `npm i -g @forge/cli`.
3. Create an API token at id.atlassian.com, then `forge login`.
4. In this folder: `npm install`, then `forge register` (writes the real app id into `manifest.yml`).
5. `forge deploy -e development`, then `forge install -e development --site <site>.atlassian.net --product jira`.
6. Run `forge lint` and fix anything it reports.

## Judges' installation link

Deploy with `forge deploy -e production`, then in the developer console (developer.atlassian.com/console) open the app, choose Distribution, and generate the installation link. See "Start sharing your app" in the Forge docs.

## Layout

- `manifest.yml`: modules and scopes
- `prompts/prompt.md`: agent instructions
- `src/core.js`: search, conflict check, recording
- `src/twg.js`: Teamwork Graph client
- `src/store.js`: Forge KVS storage
- `src/text.js`: tokenizer, scoring, ADF helpers
- `src/frontend/index.jsx`: issue panel (UI Kit)
