---
file_type: documentation
title: Quickstart: Validate Agent Profile Unification
description: Runnable checks for canonical profiles, shared instructions, adapters and migration.
version: v1.0
last_updated: '2026-11-27'
owners: ["LightSpeed Team"]
tags: ["agents", "quickstart", "validation"]
status: active
stability: experimental
domain: governance
---

# Quickstart: Validate Agent Profile Unification

## Prerequisites

- Node and npm installed.
- Repository dependencies installed with `npm ci`.
- A pinned Claude Code CLI available for platform validation.

## Repository checks

```bash
npm run validate:skills
npm run validate:agents
node scripts/validation/validate-agents.js --json
npm run lint
npm run typecheck
```

Expected: active profiles are validated, none are unexpectedly skipped, and all commands exit 0.

## Adapter and marketplace checks

```bash
claude plugin validate agents --strict --json
claude plugin validate .claude-plugin/marketplace.json --strict --json
```

Expected: both exit 0 and the adapter lists only canonical profiles.

## Shared-instruction check

1. Start Claude Code in the repository.
2. Run `/context all`.
3. Confirm `CLAUDE.md` loads and includes the imported `AGENTS.md` content once.

## Scaffold check

```bash
npm run create:agent -- --batch /tmp/agent-fixtures.json
```

Use one profile-only fixture and one fixture with an implementation directory. Validate both generated profiles and confirm no generated attribution footer is present.

## Migration check

```bash
node .github/scripts/generate-agent-index.js
git diff --check
```

Expected: the generated catalogue changes only where profiles changed, and no implementation code or history is lost.
