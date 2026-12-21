---
name: techdocs-dev-loop
description: >-
  Orchestrates a closed-loop multi-agent development, review, and browser visual QA workflow
  for tech_docs_web using invoke_subagent, send_message, and chrome_devtools MCP. Use when
  implementing features, fixing UI or logic bugs, or running a review-first audit on Desktop
  (1440x900) and Mobile (360x800) viewports.
---

# TechDocs Multi-Agent Dev Loop

Closed-loop orchestration protocol separating **Coding**, **Code Review**, and **Browser Visual QA** across dedicated subagent sessions linked by `conversationId` and `send_message`.

## Entry Modes

1. **Full Loop:** `Code -> Static Gates -> (Code Review || Visual QA) -> Fix Loop -> Final Report`
2. **Review-First Mode:** `Static Gates -> (Code Review || Visual QA) -> Consolidated Backlog -> (Wait for approval before Fix)`

Use **Review-First Mode** when diagnosing unclear UI regressions or auditing the current branch before modifying source files.

## Subagent Roles (`define_subagent`)

Define once per conversation (reuse via `send_message` across rounds — never spawn duplicate reviewers unless the old session is dead):

| Role Name | `EnableWriteTools` | `EnableMCPTools` | Model Guidance | Skill to Read |
| :--- | :---: | :---: | :--- | :--- |
| `techdocs-coder` | `true` | `false` | `flash` for scoped edits, `inherit` for complex refactors | `receiving-code-review`, `systematic-debugging`, `verification-before-completion` |
| `techdocs-reviewer` | `false` | `false` | `inherit` | `techdocs-code-review` |
| `techdocs-visual-qa` | `false` | `true` | `inherit` | `techdocs-visual-qa` |

> **Watchdog Requirement:** Immediately after calling `invoke_subagent`, call `schedule` (`DurationSeconds: 300`–`480`, `TimerCondition: 'any'` for parallel subagents or the specific `conversationId`). Remind every subagent to pass `NotificationTimeoutSeconds` on all non-daemon `run_command` calls.

## Execution Protocol

### Phase 0 — Static Gates
Run in `c:\Users\vuman\Documents\Obsidian Vault\60_Apps_Tools\tech_docs_web` (PowerShell 5.1 syntax — use `;` and `$LASTEXITCODE`, never `&&`):
```powershell
$env:ASTRO_TELEMETRY_DISABLED="1"; npm run typecheck; $tc=$LASTEXITCODE; npm run lint; $ln=$LASTEXITCODE; npm test; $ts=$LASTEXITCODE; Write-Output "EXIT_CODES typecheck=$tc lint=$ln test=$ts"
```
*(Note: `tests/scanner.test.ts` reads external Windows NTFS junctions; if it hits `EPERM` inside the sandbox, re-run `npx vitest run tests/scanner.test.ts` with `BypassSandbox: true`.)*
Record exact exit codes and error counts. A task cannot pass review if any gate fails.

### Phase 1 — Parallel Audit (Round `r`)
1. Ensure local dev server is running outside the sandbox when executing Visual QA:
   ```powershell
   $env:TURSO_DATABASE_URL="file:./.local/techdocs.db"; $env:TURSO_AUTH_TOKEN=""; npx astro dev --host 127.0.0.1 --port 4321
   ```
   (`BypassSandbox: true`, `IsDaemon: true`).
2. Dispatch `techdocs-reviewer` and `techdocs-visual-qa` in parallel with exact scope (git range or file list, routes, static gate output). Never pass the orchestrator's entire conversation history.
3. Wait for both verdicts. If `techdocs-visual-qa` lacks access to `chrome_devtools` MCP tools, the orchestrator executes the `techdocs-visual-qa` checklist directly using `call_mcp_tool(ServerName="chrome_devtools", ...)`.

### Phase 2 — Feedback & Fix Loop (`MAX_ROUNDS = 3`)
- If `REVIEW_VERDICT == APPROVE` **AND** `UI_VERDICT == PASS` (no `BLOCKER` or `MAJOR` items remain): proceed to **Phase 3**.
- Otherwise:
  1. Consolidate only `BLOCKER` and `MAJOR` findings (list `MINOR` items separately as non-blocking).
  2. Send a structured fix packet via `send_message` to `techdocs-coder` (referencing `receiving-code-review`: verify each item technically against the codebase, push back with evidence if a finding is invalid).
  3. Require `techdocs-coder` to re-run Phase 0 static gates and return a fresh `HANDOFF_PACKET`.
  4. Send the updated diff/summary back to the **same** `techdocs-reviewer` and `techdocs-visual-qa` sessions via `send_message` for Round `r + 1`.
  5. Stop and escalate to the user if `r > MAX_ROUNDS` (3 rounds) — treat repeated failures as an architectural/spec issue rather than looping.

### Phase 3 — Cleanup & Report
1. Close opened Chrome DevTools pages (`close_page`).
2. Stop the `astro dev` daemon (`manage_task` `Action: 'kill'`).
3. Cancel any active watchdog schedule.
4. Emit a concise report referencing verified evidence (exit codes, `file:line`, DOM probe metrics, screenshot paths). Apply `verification-before-completion`.

## Standardized Handoff Schemas

### `HANDOFF_PACKET` (`techdocs-coder` -> Orchestrator)
```markdown
### HANDOFF_PACKET (Round N)
- **Changed Files:** `path/to/file1`, `path/to/file2`
- **Summary:** concise bullet list of changes tied to ticket IDs
- **Pushback / Rejected Items:** `ID: technical reason with file:line` (or `None`)
- **Static Gates:** `typecheck=<exit>` | `lint=<exit>` | `test=<exit> (X/Y passed)`
```

### `REVIEW_VERDICT` (`techdocs-reviewer` -> Orchestrator -> `techdocs-coder`)
```markdown
### REVIEW_VERDICT: APPROVE | REQUEST_CHANGES
- **Strengths:** specific positive observations
- **Findings:**
  | ID | Severity | File:Line | Guardrail / Spec | Evidence & Fix Required |
  | :--- | :--- | :--- | :--- | :--- |
- **Declined to Judge:** one line per skipped concern + reason (or `None`)
```
Severity levels: `BLOCKER` (broken build/security/hard guardrail), `MAJOR` (layout bug, contract violation, missing edge case), `MINOR` (style/polish, non-blocking).

### `UI_VERDICT` (`techdocs-visual-qa` -> Orchestrator -> `techdocs-coder`)
```markdown
### UI_VERDICT: PASS | FAIL
- **Coverage Matrix:** `(Route x Viewport x Theme)` status table
- **Console / Network Errors:** exact count and samples
- **Findings:**
  | ID | Severity | Route + Viewport + Theme | Selector / Area | Measured Evidence | Screenshot | Fix Required |
  | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
```
