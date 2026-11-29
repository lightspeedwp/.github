---
file_type: agent-index
title: Agent Profiles Library
description: Canonical agent profiles, optional implementation support and validation entry points.
created_date: '2026-08-29'
last_updated: '2026-11-29'
status: active
domain: governance
stability: stable
tags: ['agents', 'profiles', 'documentation', 'ai-operations']
owners: ['lightspeedwp/maintainers']
---

# Agent Profiles Library

Every active agent has one canonical root profile at `agents/<name>.agent.md`. An `agents/<name>/` folder is optional implementation support; it is not a second profile source and does not need an `AGENT.md` entry file.

The generated [Agent Index](../docs/AGENT-INDEX.md) is the catalogue of all 67 canonical profiles. Use it for discovery, status, categories and implementation links.

## Layout

```text
agents/
├── <name>.agent.md          # Canonical profile
├── <name>/                  # Optional implementation support
│   ├── README.md
│   ├── skills/
│   ├── tests/
│   └── config/
└── .claude-plugin/
    └── plugin.json          # Explicit Claude Code adapter
```

Nested `.agent.md` files under implementation, archive, example or template folders are not canonical profiles. Plugin-scoped agents remain part of their plugin.

## Create an agent

Use the scaffold rather than copying a legacy folder layout:

```bash
npm run create:agent
```

For a profile-only agent, set `profileOnly: true` in a batch fixture. Complex agents keep the default implementation folder. Both forms must pass the repository validators without manual repair.

## Validate profiles

```bash
npm run validate:skills
npm run validate:agents
npm run validate:agent-hooks
node .github/scripts/generate-agent-index.js --check
```

Claude Code adapter and marketplace validation runs in the documentation workflow with a pinned CLI version.

## Related documentation

- [Agent Standards](../docs/AGENT_STANDARDS.md)
- [Agent Developer Guide](../docs/AGENT-DEVELOPER-GUIDE.md)
- [Generated Agent Index](../docs/AGENT-INDEX.md)
- [Specification 029](../.github/specs/029-agent-profile-unification/spec.md)
