---
file_type: documentation
title: Research: Agent Profile Unification
description: Decisions and evidence for canonical agent profiles, Claude plugin loading and validation.
version: v1.0
last_updated: '2026-11-27'
owners: ["LightSpeed Team"]
tags: ["agents", "research", "claude-code", "github-copilot"]
status: active
stability: experimental
domain: governance
---

# Research: Agent Profile Unification

## Decisions

### D-001: Root profiles remain canonical

GitHub documents organisation agents in root `agents/` of the organisation `.github` or `.github-private` repository. Claude Code documents project, user, managed and plugin agent locations instead.

**Decision**: keep `agents/<name>.agent.md` canonical and adapt it for Claude Code.

**Sources**:

- <https://docs.github.com/en/copilot/how-tos/administer-copilot/manage-for-organization/prepare-for-custom-agents>
- <https://code.claude.com/docs/en/sub-agents#choose-the-subagent-scope>

### D-002: Use an explicit plugin rooted at `agents/`

Claude plugin manifests accept explicit agent `.md` files, and a manifest `agents` key replaces the default scan. A plugin rooted at `agents/` can therefore list only canonical profiles.

**Decision**: add `agents/.claude-plugin/plugin.json` with an explicit profile list.

**Evidence**: a temporary plugin using `./sample.agent.md` passed Claude Code 2.1.332 strict validation and appeared in `provides.agents`.

**Source**: <https://code.claude.com/docs/en/plugins/manifest-reference#path-only-fields>

### D-003: Distribute through a root marketplace

Marketplace entries resolve relative sources from the marketplace root, and `./` names a directory inside it.

**Decision**: add root `.claude-plugin/marketplace.json` with `source: "./agents"`.

**Evidence**: the temporary marketplace passed strict validation.

**Source**: <https://code.claude.com/docs/en/plugins/marketplace-reference#relative-path-plugin-source>

### D-004: Import shared instructions

Claude Code reads `CLAUDE.md` instead of `AGENTS.md` by default when both exist. A real `@AGENTS.md` import keeps one shared source.

**Decision**: replace the prose-only instruction in `CLAUDE.md` with an import.

**Source**: <https://code.claude.com/docs/en/memory#share-one-file-with-other-coding-tools>

### D-005: Use the generated catalogue

`.github/scripts/generate-agent-index.js` already indexes root, repository and plugin `.agent.md` files. `agents/agent.md` is a stale secondary index with broken paths.

**Decision**: point governance at `docs/AGENT-INDEX.md`; retire or reduce `agents/agent.md` to a pointer.

### D-006: Make validation authoritative

`validate-skills.js` runs in active CI but uses constants and a baseline. The two standalone validators are local-only, and one skips profiles without `file_type`.

**Decision**: consolidate the profile contract, fail unexpected skips, align date/tool schemas and add pinned platform validation after repairs.

### D-007: Migrate without behaviour changes

The 35 legacy folders contain implementation value and no exact root-profile/folder-name duplicates.

**Decision**: create root profiles, preserve folders as optional implementation, and remove legacy entry files only after references migrate.

## Alternatives rejected

- **Copy profiles into `.claude/agents/`**: creates two sources and drift.
- **Symlink profiles into `.claude/agents/`**: portability and external-import issues.
- **Keep a universal code/spec pair**: contradicts the adopted GitHub layout and burdens profile-only agents.
- **Enable strict plugin CI immediately**: all eight current plugin manifests fail, so it would block unrelated work before a baseline exists.
