---
file_type: documentation
title: Feature Specification: Agent Profile Unification
description: Unifies canonical agent profiles, shared instructions, Claude plugin loading, validation and migration.
version: v1.0
last_updated: '2026-11-27'
owners: ["LightSpeed Team"]
tags: ["agents", "claude-code", "github-copilot", "validation", "migration", "spec-kit"]
status: active
stability: experimental
domain: governance
---

# Feature Specification: Agent Profile Unification

**Feature Branch**: `docs/git-2878-agent-standards-rewrite`

**Created**: 2026-11-27

**Status**: Active

**Input**: Resolve the root `AGENTS.md` conflict tracked in [issue #4142](https://github.com/lightspeedwp/.github/issues/4142) and [PR #4141](https://github.com/lightspeedwp/.github/pull/4141): keep one canonical agent source, make shared instructions load reliably, and align validation and migration.

## User Scenarios & Testing (mandatory)

### User Story 1 - Create an agent from one canonical profile (Priority: P1)

A contributor creates a new agent without having to understand separate GitHub, Claude Code and legacy folder conventions.

**Why this priority**: The current rules and tooling disagree about the required entry file and whether implementation code is mandatory.

**Independent Test**: Create a profile-only agent and a complex agent with an implementation folder, then validate both through the repository checks.

**Acceptance Scenarios**:

1. **Given** a new simple agent, **When** the contributor follows the standard, **Then** one root `agents/<name>.agent.md` profile is created and no implementation folder is required.
2. **Given** a complex agent, **When** the contributor adds code, **Then** the profile remains canonical and `agents/<name>/` holds optional implementation, tests and configuration.
3. **Given** either profile, **When** validation runs, **Then** required governance fields are present, `tools` is a YAML list, `last_updated` is an ISO date and no active profile is skipped.

### User Story 2 - Load the same profiles in Claude Code (Priority: P1)

A Claude Code user can load the canonical profiles without maintaining copied or symlinked duplicates.

**Why this priority**: Root `agents/` is not a Claude Code discovery location, so the canonical source is otherwise invisible to that client.

**Independent Test**: Install the agent plugin from the root marketplace in a clean Claude Code session and list the available agents.

**Acceptance Scenarios**:

1. **Given** the agent plugin and marketplace, **When** a user installs them, **Then** the canonical root profiles are available as plugin agents.
2. **Given** legacy templates and reference Markdown under `agents/`, **When** the plugin loads, **Then** those documents are not exposed as agents.
3. **Given** a profile that needs hooks or MCP servers, **When** it loads as a plugin agent, **Then** those capabilities are provided by supported plugin configuration rather than ignored agent frontmatter.

### User Story 3 - Read one set of shared instructions (Priority: P1)

A contributor using GitHub Copilot or Claude Code receives the same organisation rules without `AGENTS.md` being silently displaced.

**Why this priority**: This repository has both `AGENTS.md` and `CLAUDE.md`; Claude Code otherwise prefers the latter.

**Independent Test**: Inspect loaded memory in Claude Code and verify repository instructions in a supported GitHub Copilot surface.

**Acceptance Scenarios**:

1. **Given** both instruction files, **When** Claude Code starts, **Then** `CLAUDE.md` imports `AGENTS.md` and the shared rules are present once.
2. **Given** a GitHub Copilot session, **When** organisation agents are used, **Then** root `agents/*.agent.md` is the verified source and repository-level overrides retain documented precedence.
3. **Given** the organisation-wide rules file, **When** another LightSpeed repository consumes it, **Then** links to repository-specific standards remain valid.

### User Story 4 - Validate and migrate the existing estate (Priority: P2)

A maintainer can migrate current profiles and legacy folder agents without losing implementation code or masking known failures.

**Why this priority**: The repository contains 32 root profiles, 35 legacy folder agents and a baseline of known validation findings.

**Independent Test**: Run all agent validators and the pinned platform validator after each migration batch.

**Acceptance Scenarios**:

1. **Given** an existing root profile, **When** it is migrated, **Then** governance fields are added and its behaviour is preserved.
2. **Given** a legacy folder agent, **When** it is migrated, **Then** a root profile is created and the folder remains as optional implementation support.
3. **Given** all active agents, **When** validation completes, **Then** there is one canonical profile per agent, zero duplicate identifiers and zero unexpected skipped profiles.
4. **Given** repaired findings, **When** the baseline is refreshed, **Then** removed findings are deleted rather than hidden.

### Edge Cases

- A profile has no implementation directory.
- A legacy folder and root profile use different human-readable names but the same identifier.
- A plugin agent declares a field that plugin loading ignores.
- A repository-level GitHub agent intentionally overrides an organisation agent with the same filename/ID.
- A legacy reference document resembles an agent but is not listed in the plugin adapter.
- A downstream repository inherits `AGENTS.md` without this repository's `docs/` directory.

## Requirements (mandatory)

### Functional Requirements

- **FR-001**: The repository MUST define root `agents/<name>.agent.md` as the single canonical profile source for every active agent.
- **FR-002**: Implementation folders MUST be optional and MUST NOT be required for a profile-only agent.
- **FR-003**: Active profiles MUST carry repository governance fields `file_type`, `title` and `last_updated`, with `last_updated` written as `YYYY-MM-DD` and `tools` written as a YAML list when present.
- **FR-004**: Root `AGENTS.md` MUST describe canonical profiles, optional implementation folders, shared instructions and the generated agent index without a universal code/spec-pair requirement.
- **FR-005**: `CLAUDE.md` MUST import `AGENTS.md` so shared rules load alongside Claude-specific instructions.
- **FR-006**: The repository MUST maintain one generated agent catalogue at `docs/AGENT-INDEX.md`; any secondary index MUST link to it rather than duplicate it.
- **FR-007**: Claude Code consumption MUST use an explicit plugin adapter rooted at `agents/` that lists canonical profiles and excludes unrelated Markdown.
- **FR-008**: Distribution MUST use a root marketplace entry that resolves to the agent adapter without copying profile sources.
- **FR-009**: The agent scaffold and template MUST create valid profiles, make implementation optional and omit generated attribution footers.
- **FR-010**: Repository validators MUST enforce the canonical profile contract, report unexpected skips as failures and stop requiring legacy folder entry files or provider fields.
- **FR-011**: Schema and date/tool disagreements MUST be reconciled so all authoritative validators accept the same documented example.
- **FR-012**: Legacy folder agents MUST be migrated in controlled batches while preserving implementation code, tests, configuration and history.
- **FR-013**: A pinned Claude Code CLI MUST validate the adapter and marketplace in CI after existing findings are repaired or explicitly baselined.
- **FR-014**: Specification 014 and all live standards, indexes and contributor guidance MUST be reconciled with the adopted structure.
- **FR-015**: The change MUST NOT modify locked labels, issue types, issue templates, PR templates or routing configuration.

### Key Entities

- **Agent profile**: The canonical Markdown definition and platform/governance frontmatter for one agent.
- **Implementation folder**: Optional code, tests, configuration and documentation that supports a profile.
- **Agent adapter**: The Claude plugin manifest that explicitly exposes canonical profiles.
- **Marketplace entry**: The distribution record that resolves to the adapter.
- **Agent catalogue**: The generated searchable index of canonical profiles.
- **Validation baseline**: The reviewed set of known findings that may exist temporarily during migration.

## Success Criteria (mandatory)

### Measurable Outcomes

- **SC-001**: 100% of active agents have exactly one canonical root profile and zero duplicate identifiers.
- **SC-002**: All repository agent validators complete with zero unexpected skips and zero unbaselined failures.
- **SC-003**: A pinned Claude Code CLI validates both the agent adapter and root marketplace with exit code 0.
- **SC-004**: A clean Claude Code session lists the plugin agents, and a supported GitHub Copilot surface discovers the organisation profiles.
- **SC-005**: The scaffold creates both a profile-only agent and a complex agent that pass validation without manual repair.
- **SC-006**: No implementation code, tests or historical changelog content is lost during migration.
- **SC-007**: All required CI checks and focused agent validation suites pass at the final commit.

## Assumptions

- The user has authorised expanding PR #4142's linked implementation into PR #4141.
- Root `AGENTS.md` may now be amended as part of this approved resolution.
- Existing agent behaviour and model choices are preserved unless a separate issue approves a change.
- The repository remains the canonical source; generated copies and symlinks are not acceptable long-term adapters.
- Locked governance files remain out of scope.

## Out of Scope

- Changing agent prompts, capabilities or model policy without a separate request.
- Rewriting skills, hooks, workflows or Copilot prompt content.
- Creating or editing Linear issues and comments.
- Merging the pull request.
