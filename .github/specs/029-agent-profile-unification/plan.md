---
file_type: documentation
title: Implementation Plan: Agent Profile Unification
description: Implements one canonical agent profile source with shared instructions, a Claude adapter and aligned validation.
version: v1.0
last_updated: '2026-11-27'
owners: ["LightSpeed Team"]
tags: ["agents", "claude-code", "github-copilot", "validation", "migration"]
status: active
stability: experimental
domain: governance
---

# Implementation Plan: Agent Profile Unification

**Branch**: `docs/git-2878-agent-standards-rewrite` | **Date**: 2026-11-27 | **Spec**: [spec.md](./spec.md)

## Summary

Keep root `agents/*.agent.md` as the only canonical profile source, make implementation folders optional, import shared `AGENTS.md` rules from `CLAUDE.md`, expose the profiles through an explicit Claude plugin adapter and root marketplace, and align generators, schemas, validators, CI and existing agents with that contract.

## Technical Context

**Language/Version**: Markdown, YAML, JSON, JavaScript and CommonJS; Node 26 and npm 11 in the current environment.

**Primary Dependencies**: SpecKit 1.4.5, Claude Code CLI 2.1.332 or a deliberately pinned later version, existing Jest/Ajv/js-yaml tooling.

**Storage**: Git-tracked files; no database.

**Testing**: Jest, node:test where already configured, repository validators, ShellCheck, actionlint and pinned `claude plugin validate --strict --json`.

**Target Platform**: GitHub Copilot organisation agents and Claude Code plugins on Linux, with portable Markdown and JSON.

**Project Type**: Governance repository and portable AI asset source.

**Performance Goals**: Validation remains proportional to changed files where CI supports it; no runtime performance change is expected.

**Constraints**: No locked labels, issue types, templates or routing files. No duplicate profile sources. No silent validator skips. No merge.

**Scale/Scope**: 32 root profiles, 35 legacy folder agents, eight existing plugins and one generated agent catalogue.

## Constitution Check

- **I. Governance authority**: the user authorised the root `AGENTS.md` decision through issue #4142 and PR #4141.
- **II. Locked governance**: no locked file is changed.
- **III. Asset boundaries**: canonical profiles stay under root `agents/`; implementation code stays in optional top-level asset folders. The root `.claude-plugin/marketplace.json` is a platform-required configuration file, so the constitution's fixed-path exception applies.
- **IV. Technology-agnostic guidance**: central rules describe outcomes; platform-specific field names appear only where the platform requires them.
- **V/VIII. Branch strategy**: the existing `docs/` branch remains valid for this decision/implementation PR.
- **VI. UK English, accessibility and security**: all new content follows these rules; no secrets are introduced.
- **VII. Specification quality**: specification 029 and its checklist are complete.
- **IX/X. Changelog and validation**: the changelog and automated gates remain authoritative.

## Project Structure

### Documentation

```text
.github/specs/029-agent-profile-unification/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/agent-adapter.md
├── checklists/requirements.md
└── tasks.md
```

### Source and assets

```text
AGENTS.md
CLAUDE.md
agents/
├── .claude-plugin/
│   └── plugin.json
├── <name>.agent.md
└── <name>/                         # Optional implementation support
.claude-plugin/
└── marketplace.json
scripts/
├── hooks/                          # Executable shell hook entry points
├── templates/agent.template.md
└── validation/
.schemas/frontmatter.schema.json
schemas/agent-config.schema.json
docs/AGENT-INDEX.md
.github/workflows/documentation.yml
```

**Structure Decision**: the plugin root is `agents/`, with an explicit `agents` list in its manifest. This prevents legacy reference Markdown from loading and avoids copying profiles. The marketplace source is `./agents`.

## Complexity Tracking

No constitution violations require justification.
