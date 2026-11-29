---
file_type: documentation
title: Data Model: Agent Profile Unification
description: Canonical fields and relationships for agent profiles, adapters, marketplace entries and validation state.
version: v1.0
last_updated: '2026-11-27'
owners: ["LightSpeed Team"]
tags: ["agents", "data-model", "validation"]
status: active
stability: experimental
domain: governance
---

# Data Model: Agent Profile Unification

## AgentProfile

| Field            | Required | Constraint                                                          |
| ---------------- | -------- | ------------------------------------------------------------------- |
| `name`           | Yes      | Non-empty; unique across active profiles; no colon for Claude Code. |
| `description`    | Yes      | Non-empty; GitHub requires it, Claude Code requires it.             |
| `tools`          | No       | YAML list of strings in repository profiles.                        |
| `model`          | No       | Platform-supported model identifier or omission.                    |
| `file_type`      | Yes      | Constant `agent`.                                                   |
| `title`          | Yes      | Non-empty repository title.                                         |
| `last_updated`   | Yes      | ISO date `YYYY-MM-DD`.                                              |
| `implementation` | No       | Repository-relative path to an optional `agents/<name>/` folder.    |

The Markdown body is the system prompt. Supporting files do not replace it.

## ImplementationFolder

- Optional.
- Contains executable code, tests, configuration, changelog and README material.
- Tests live under `tests/` or `__tests__/`.
- Executable shell entry points live under root `scripts/hooks/`, not in documentation folders.

## AgentAdapter

| Field         | Required    | Constraint                                                                |
| ------------- | ----------- | ------------------------------------------------------------------------- |
| `name`        | Yes         | Unique kebab-case plugin identifier.                                      |
| `version`     | Recommended | Stable plugin version.                                                    |
| `description` | Recommended | Human-readable purpose.                                                   |
| `author.name` | Recommended | Responsible team.                                                         |
| `agents`      | Yes         | Explicit list of `./<profile>.agent.md` paths; replaces default scanning. |

## MarketplaceEntry

| Field    | Required | Constraint                       |
| -------- | -------- | -------------------------------- |
| `name`   | Yes      | Matches the adapter plugin name. |
| `source` | Yes      | `./agents`.                      |

## ValidationState

- **valid**: all authoritative checks pass.
- **invalid**: one or more checks reject the profile or adapter.
- **skipped**: not acceptable for an active canonical profile.
- **baselined**: a reviewed temporary finding with an owner and removal condition.

## Relationships

- One `AgentProfile` has zero or one `ImplementationFolder`.
- One `AgentAdapter` lists many `AgentProfile` entries.
- One `MarketplaceEntry` resolves to one `AgentAdapter`.
- One generated catalogue lists every active `AgentProfile`.
