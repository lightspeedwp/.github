---
file_type: documentation
title: agent-spec-validator Hook
description: Validates agent AGENT.md YAML frontmatter for required multi-provider fields and value formats.
version: v0.1.0
last_updated: '2026-07-22'
owners:
  - lightspeedwp/maintainers
domain: governance
tags:
  - hooks
  - agents
  - validation
---

# agent-spec-validator

Validates agent AGENT.md YAML frontmatter for required multi-provider fields and value formats.

## Triggers

pre-commit, pre-push

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:563eb611a64e397dd9a268bf5492f4338505d20686679043f19b56c92bd6174e -->

## Usage

Pass the agent directory that contains `AGENT.md` as `<path>`.

```bash
node hooks/agent-spec-validator/index.js <path>
```

For example, from the repository root:

```bash
node hooks/agent-spec-validator/index.js agents/chat-closure-agent
```

<!-- /coderabbit-ai-generated:v1 -->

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
