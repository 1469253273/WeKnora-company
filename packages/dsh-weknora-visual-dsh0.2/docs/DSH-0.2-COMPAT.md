# DSH 0.2.x compatibility notes

This package is the community `dsh-weknora-visual` 0.6.0 compatibility line
(upstream commit `c8db0a7`, the parent of the upstream DSH 0.3.0 adaptation
commit `c96a200`).

The executable source is unchanged from that compatibility line. This copy
sets the package version to `0.6.3-dsh0.2`, declares
`engines.dsh: ^0.2.2-rc.5` (which also excludes all 0.3.0 pre-releases),
includes the preview docs in the npm
package, documents the DSH 0.2.x install path, adds the department
shared-space synchronization described below, and adds a save-to-KB action to
the DSH `conversation.chat.assistant-actions` slot. It also renames all
user-facing WeKnora wording to StarMemory (technical IDs keep their compatible
`weknora` names).

Verified on macOS with Node 24.21.0:

- DSH 0.2.2-rc.5: the StarMemory sidebar entry, the StarMemory knowledge-base
  workbench, and the **Settings → StarMemory 知识库** page all render.
- DSH 0.2.3-alpha.4: the StarMemory sidebar entry renders after first-run dialogs.
- The package's 38 Node tests pass, including shared-KB and shared-agent merge
  coverage, the fallback when those endpoints are absent or denied, and
  completed-turn archive formatting.
- A fresh DSH 0.2.2-rc.5 profile can install the packaged `.tgz` with
  `dsh plugin --profile web add <file>` and load the plugin without the
  missing-dependency error that a plain directory link may produce.

DSH 0.3.0 and later changed the browser connection admission contract; use
upstream `dsh-weknora-visual` 0.7.x there instead of this compatibility line.

## Department shared-space synchronization

The client now calls `GET /api/v1/shared-knowledge-bases` alongside
`GET /api/v1/knowledge-bases` and merges the rows by knowledge-base ID. Shared
rows carry `shared`, `organization_id`, `organization_name`, `permission` and
`source_tenant_id`; the workbench shows a **Shared** badge with the
organization/department name. `/api/v1/shared-agents` is also merged when the
API key can list it. Both extra endpoints fall back cleanly on 403/404 so older
StarMemory builds and retrieve-only keys keep their previous behavior.

Visibility remains a server-side decision (own department plus all ancestor
departments; no sibling/child inheritance). Department CRUD and CSV roster
import stay in the main StarMemory admin UI; the plugin only consumes the result.
The tenant API key maps to the tenant's earliest owner user, so that user must
be present in the department roster for department-shared KBs to appear.

## Built-in knowledge precipitation

Knowledge precipitation no longer requires dsh-mnemon. The plugin listens to
`agent/turn-stopping` (and backfills via `agent/pre-step`) and, when both
`autoArchiveEnabled` and `allowWrite` are on with a valid
`autoArchiveKnowledgeBaseId`, saves a Markdown note for each completed turn.
Only user messages and model text blocks are kept; reasoning, tool calls and
system/developer injections are excluded. The note has a truncation marker for
large turns and is stored through the same `saveManualKnowledge` path as the
proactive save button.
