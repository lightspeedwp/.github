---
file_type: documentation
title: agent-spec-validator Hook
description: Validates canonical agents/<name>.agent.md YAML frontmatter against the root-profile schema.
version: v0.2.0
last_updated: '2026-11-29'
owners:
  - lightspeedwp/maintainers
domain: governance
tags:
  - hooks
  - agents
  - validation
---

# agent-spec-validator

Validates canonical `agents/<name>.agent.md` YAML frontmatter against the root-profile schema.

## Input

Pass a canonical `agents/<name>.agent.md` profile or a directory that resolves to exactly one sibling or local profile. Retired `AGENT.md`-only layouts are not accepted.

Required fields are `name`, `description`, `file_type: agent`, `title` and `last_updated` in `YYYY-MM-DD` form.

## Triggers

pre-commit, pre-push

## Usage

```bash
node hooks/agent-spec-validator/index.js <path>
```

Programmatic:

```js
const hook = require("./hooks/agent-spec-validator");
const { valid, errors, warnings } = hook.validate("<path>");
```

Returns `{ valid: boolean, errors: string[], warnings: string[] }`. Exit code is
`1` when `valid` is `false`. Tests live in `__tests__/`.

[🔗 Website](https://lightspeedwp.agency) · [📧 Contact](https://lightspeedwp.agency/contact) · [👥 Contributors](https://github.com/lightspeedwp/.github/graphs/contributors)

## Contributing

Please see [CONTRIBUTING.md](CONTRIBUTING.md) for details.

*Maintained with ❤️ by the 🚀 LightSpeedWP Automation Team*
[Org Profile](https://github.com/lightspeedwp/.github/tree/main/profile)
