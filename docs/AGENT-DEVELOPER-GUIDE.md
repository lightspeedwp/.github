---
file_type: documentation
title: Agent Developer Guide
description: Create, validate and distribute canonical agent profiles with optional implementation support.
created_date: '2026-08-30'
last_updated: '2026-11-29'
author: LightSpeed Team
language: en
version: 2.0.0
status: active
stability: stable
domain: governance
owners: ['LightSpeed Team']
tags: ['agents', 'profiles', 'scaffolding', 'validation']
---

# Agent Developer Guide

This guide describes the canonical contract in specification 029. Read [Agent Standards](./AGENT_STANDARDS.md) for platform field details and [Agent Index](./AGENT-INDEX.md) for the generated catalogue.

## Canonical layout

Every active agent has exactly one root profile:

```text
agents/
├── my-agent.agent.md          # Required canonical profile
└── my-agent/                  # Optional implementation support
    ├── README.md
    ├── skills/
    ├── tests/
    └── config/
```

A profile-only agent needs no implementation folder. Nested `.agent.md` files under implementation, archive, example or template folders are not canonical profiles. Do not create a second `AGENT.md` entry file in the implementation folder.

## Create a profile

Use the repository scaffold:

```bash
npm run create:agent
```

For batch generation, provide a JSON array. Set `profileOnly: true` when no implementation folder is needed:

```json
[
  {
    "name": "my-agent",
    "title": "My Agent",
    "description": "Performs one clearly defined task.",
    "profileOnly": true,
    "tools": ["Read", "Grep"]
  }
]
```

```bash
npm run create:agent -- --batch /tmp/agent-fixtures.json
```

The complex-agent default creates `agents/my-agent/` with a README and a valid `SKILL.md`. The canonical profile remains `agents/my-agent.agent.md`.

## Required frontmatter

| Field          | Type   | Rule                                       |
| -------------- | ------ | ------------------------------------------ |
| `name`         | String | Non-empty display name.                    |
| `description`  | String | Non-empty summary of the agent's purpose.  |
| `file_type`    | String | Must be `agent`.                           |
| `title`        | String | Non-empty repository governance title.     |
| `last_updated` | String | A real calendar date in `YYYY-MM-DD` form. |

Write `tools` as a YAML list when present:

```yaml
tools:
  - Read
  - Grep
```

Comma-separated tool strings are rejected. Other repository metadata, such as `category`, `status`, `version`, `owners` and `tags`, may be included where useful. Use `model` only for a deliberate platform-specific choice.

## Implementation support

Keep executable code, tests, configuration and detailed technical documentation under the optional `agents/<name>/` folder. Link to it from the canonical profile with an `implementation` field and relative Markdown links.

New executable shell entry points belong under `scripts/hooks/`, not in the implementation folder or `.github/`.

## Validation

Run the focused checks before committing:

```bash
npm run validate:skills
npm run validate:agents
npm run validate:agent-hooks
npm run validate:structure
node .github/scripts/generate-agent-index.js --check
```

The active profile validators must report every canonical root profile, reject duplicate names and fail on unexpected skips. A reviewed baseline may contain known skill findings, but fixed entries must be removed.

Test implementation code in `tests/` or `__tests__/` next to the code it covers. The repository Jest configuration discovers `*.test.js`, `*.test.ts`, `*.test.mjs` and `*.test.cjs` in those folders.

## Claude Code distribution

Claude Code loads the canonical profiles through `agents/.claude-plugin/plugin.json`. The adapter lists profiles explicitly so templates, examples and nested implementation Markdown are not exposed as agents. The root `.claude-plugin/marketplace.json` points to `./agents`.

The documentation workflow validates both manifests with a pinned Claude Code CLI. After installing the plugin from a clean configuration, run `/context all` to confirm the plugin agents are listed and that `CLAUDE.md` imports `AGENTS.md`.

## GitHub Copilot distribution

GitHub Copilot organisation agents use root `agents/*.agent.md` in the organisation `.github` repository. A repository agent in `.github/agents/*.agent.md` overrides an organisation agent with the same filename or ID. Keep this distribution layer separate from the Claude adapter; do not copy canonical profiles into a second source tree.

## Migration

Move or rename a legacy agent only with a migration issue that records the source path, target path and validation plan. Preserve implementation code, tests, configuration and history. Update relative links and tests that referenced the old entry file, then run all profile validators and regenerate the catalogue.
