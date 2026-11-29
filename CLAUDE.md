# CLAUDE.md — LightSpeed .github

@AGENTS.md

## Claude Code agent profiles

The canonical profiles are root `agents/*.agent.md`. Claude Code loads the same files through `agents/.claude-plugin/plugin.json`; the root `.claude-plugin/marketplace.json` distributes that adapter without copying the profiles.

Shared repository rules come from the `@AGENTS.md` import above. Keep Claude-specific guidance in this file and shared guidance in `AGENTS.md` so there is one maintenance source.

## Verify loaded context

After installing the `lightspeed-agents` plugin from `lightspeed-agent-marketplace`, run `/context all` and confirm:

- the plugin agents are listed; and
- repository `CLAUDE.md` and imported `AGENTS.md` appear under memory files.

## Related files

- [Agent Standards](./docs/AGENT_STANDARDS.md) — canonical profile contract and validation.
- [Agent Index](./docs/AGENT-INDEX.md) — generated catalogue of canonical profiles.
- [Plugin Standards](./docs/PLUGINS_STANDARDS.md) — adapter and marketplace rules.
- [Specification Catalog](./.github/specs/CATALOG.md) — governance specifications.
