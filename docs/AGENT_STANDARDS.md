---
file_type: documentation
title: Agent Standards
description: Canonical repository layout, platform fields, governance fields and validation for agent profiles.
version: '2.0.0'
last_updated: '2026-11-29'
---

# Agent Standards

This document defines the canonical **repository source layout** for agent profiles. It distinguishes that layout from each platform's discovery rules and from the repository's current state. A rule marked **enforced** names a check that rejects a violation; a rule marked **guidance** has no such check. Sources were checked on 2026-11-27.

## Scope

The canonical source is a Markdown agent profile under root `agents/`, shared working instructions in root `AGENTS.md`, and optional supporting files. GitHub Copilot organisation distribution and Claude Code plugin loading are separate platform layers. Specification 029 migrates existing profiles to this contract without changing their implementation behaviour.

## Canonical layout

```text
.
├── AGENTS.md                              # Shared repository working instructions
├── CLAUDE.md                              # Imports AGENTS.md with @AGENTS.md
├── agents/
│   ├── .claude-plugin/
│   │   └── plugin.json                    # Explicit Claude Code adapter for canonical profiles
│   ├── <name>.agent.md                    # Canonical agent profile
│   └── <name>/                            # Optional implementation support
│       ├── tests/                         # Tests for implementation code, when present
│       ├── config/                        # Optional implementation configuration
│       └── ...                            # Code and supporting documentation
├── skills/
│   └── <skill-name>/
│       └── SKILL.md                       # Portable capability used by an agent
├── plugins/
│   └── <plugin-name>/
│       ├── .claude-plugin/
│       │   └── plugin.json                # Claude Code component adapter
│       ├── agents/                        # Optional packaged agent files
│       └── skills/                        # Optional packaged skills
└── .claude-plugin/
    └── marketplace.json                   # Root marketplace with source ./agents
```

The root `agents/` and `skills/` folders are the repository's canonical sources. Claude Code does not automatically discover an arbitrary root `agents/` or `skills/` folder; it loads project, user, managed or plugin components. For agents, the plugin root is `agents/` and its manifest explicitly lists canonical profiles, excluding reference Markdown and legacy documents. A thin Claude-specific planning adapter maps the canonical plan prompt to Claude tool names without copying the profile body. Every exported profile with an explicit `tools` list must contain at least one Claude-resolvable tool; unknown Copilot identifiers are ignored, and `Read` is the safe baseline used by the migrated profiles. The root marketplace resolves `source: "./agents"`, so distribution does not copy profile sources.

## Platform layers

| Layer                              | Verified location or format                                                          | Consequence                                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| GitHub Copilot organisation agents | Root `agents/*.agent.md` in the organisation `.github` repository.                   | This is the verified organisation-distribution meaning of the canonical root folder.            |
| GitHub Copilot repository agents   | `.github/agents/*.agent.md`.                                                         | A repository agent with the same filename/ID overrides the organisation agent.                  |
| Claude Code project/user agents    | `.claude/agents/*.md` and `~/.claude/agents/*.md`.                                   | Root `agents/*.agent.md` is not a Claude Code project-discovery path.                           |
| Claude Code agent adapter          | `agents/.claude-plugin/plugin.json` with an explicit `agents` list of profile paths. | The plugin is rooted at `agents/`; unrelated Markdown is not exposed as an agent.               |
| Claude Code marketplace            | Root `.claude-plugin/marketplace.json` with `source: "./agents"`.                    | The root marketplace distributes the adapter without copying canonical profile sources.         |
| Shared working instructions        | `AGENTS.md`, imported by `CLAUDE.md` with `@AGENTS.md`.                              | GitHub support varies by surface; Claude Code loads the shared rules with its own instructions. |

## Rules and enforcement

| ID   | Rule                                                                                                                                                                                                                                                                                                                                                                                  | Source                      | Checked    | Enforcement                                                                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-01 | Store organisation agent profiles as root `agents/<name>.agent.md`.                                                                                                                                                                                                                                                                                                                   | [GH-O]                      | 2026-11-27 | **guidance** — no repository validator requires root-only placement.                                                                                          |
| A-02 | Use YAML frontmatter followed by a Markdown system prompt.                                                                                                                                                                                                                                                                                                                            | [GH-A], [CC-S]              | 2026-11-27 | **enforced** — `validate-skills.js` checks parseable frontmatter and required fields for `*.agent.md`.                                                        |
| A-03 | The repository requires non-empty `name` and `description`; GitHub itself requires only `description` and defaults `name` to the filename.                                                                                                                                                                                                                                            | [GH-A], [R-S]               | 2026-11-27 | **enforced** — `validate-skills.js` requires both for repository subagent definitions.                                                                        |
| A-04 | Write `tools` as a YAML list. Claude Code and GitHub accept a comma-separated string, but the repository rejects it. | [CC-S], [GH-A], [R-F] | 2026-11-28 | **enforced** — active `validate-skills.js` plus both standalone agent validators. |
| A-05 | Use `model` only when a platform-specific choice is needed; omission inherits the platform default.                                                                                                                                                                                                                                                                                   | [CC-S], [GH-A]              | 2026-11-27 | **guidance** — no active check validates model selection.                                                                                                     |
| A-06 | Add repository governance fields `file_type: agent`, `title` and `last_updated`. These are repository fields, not Claude Code or GitHub requirements.                                                                                                                                                                                                                                 | [R-S], [R-C], [R-F]         | 2026-11-27 | **enforced** — `validate-skills.js`, `validate-agents.js`, `validate-agent-frontmatter.js` and the unified agent schema require all three.                    |
| A-07 | Write `last_updated` as an ISO date `YYYY-MM-DD`.                                                                                                                                                                                                                                                                                                                                     | [R-F], [R-S]                | 2026-11-27 | **enforced** — `validate-skills.js`, `validate-agents.js`, `validate-agent-frontmatter.js` and the unified schema check the date shape.                       |
| A-08 | Do not require `version`, `providers` or a separate implementation file. Supporting code is optional and does not replace the Markdown profile.                                                                                                                                                                                                                                       | [CC-S], [GH-A], [R-A]       | 2026-11-27 | **guidance** — no platform requires those legacy fields.                                                                                                      |
| A-09 | Keep shared working instructions in `AGENTS.md` as ordinary Markdown without required frontmatter.                                                                                                                                                                                                                                                                                    | [AM], [CC-M]                | 2026-11-27 | **guidance** — the repository validator applies a local frontmatter dialect, but `agents.md` defines none.                                                    |
| A-10 | For Claude Code, use `.claude/agents/`, `~/.claude/agents/`, managed settings or a plugin. Managed definitions have highest priority, then session `--agents`, project, user and plugin definitions.                                                                                                                                                                                  | [CC-S]                      | 2026-11-27 | **guidance** — no repository check validates discovery scope.                                                                                                 |
| A-11 | Current Claude Code subagent fields are `name`, `description`, `tools`, `disallowedTools`, `model`, `permissionMode`, `maxTurns`, `autoCompactWindow`, `skills`, `mcpServers`, `hooks`, `memory`, `background`, `omitClaudeMd`, `effort`, `isolation`, `color`, `initialPrompt` and `experimental`. Plugin agents ignore `permissionMode`, `hooks`, `mcpServers` and `initialPrompt`. | [CC-S], [CC-C]              | 2026-11-27 | **guidance** — the local constant includes `autoCompactWindow` but remains a dated snapshot.                                                                  |
| A-12 | For GitHub profiles, `target` is `vscode` or `github-copilot`; `disable-model-invocation` and `user-invocable` control invocation; `mcp-servers` and `metadata` are not used by IDE custom agents; `infer` is retired in the general reference but remains in the CLI reference.                                                                                                      | [GH-A], [GH-C]              | 2026-11-27 | **guidance** — no repository check validates these GitHub-only semantics.                                                                                     |
| A-13 | Keep a GitHub agent prompt at or below 30,000 characters and deduplicate by filename/ID, not YAML `name`. Repository overrides organisation; organisation overrides enterprise. | [GH-A] | 2026-11-28 | **partially enforced** — `validate-agents.js` rejects duplicate canonical YAML names; prompt length and platform precedence remain guidance. |
| A-14 | Treat `.github-private` by scope: root `agents/` supports organisation/enterprise governance, while `.github-private/.github/agents/` is for private testing by members with access. Qualify preview status by client surface.                                                                                                                                                        | [GH-O], [GH-T], [GH-A]      | 2026-11-27 | **guidance** — platform documentation, not a repository gate.                                                                                                 |
| A-15 | Package canonical agents through `agents/.claude-plugin/plugin.json`, rooted at `agents/`, with an explicit list of canonical profiles and thin platform adapters where tool vocabularies differ. Component paths start `./`, stay inside the plugin root and exclude unrelated Markdown; distribute through the root marketplace. | [CC-P], [CC-C] | 2026-11-29 | **enforced** — adapter tests plus pinned Claude adapter and marketplace validation in `.github/workflows/documentation.yml`. |
| A-16 | Put tests for new implementation code in `tests/` or `__tests__/`; a single-file agent needs no implementation or test file.                                                                                                                                                                                                                                                          | [R-A], [R-J]                | 2026-11-27 | **guidance** — Jest discovers those folders, but no check requires a test for every agent.                                                                    |
| A-17 | Validate with `validate-skills.js`, both standalone agent validators, `claude plugin validate agents --strict` and `claude plugin validate .claude-plugin/marketplace.json --strict`. A skipped file is not a pass.                                                                                                                                                                   | [R-S], [R-F], [R-G], [CC-V] | 2026-11-27 | **guidance** — this is the required review procedure, not an automatic content check.                                                                         |

## Validated example

The following layout and frontmatter were validated in a throwaway tree on 2026-11-27. `validate-skills.js`, `validate-agents.js sample-agent` and `validate-agent-frontmatter.js` all exited 0 when the throwaway tree retained the nested `scripts/validation/package.json` module boundary.

`agents/sample-agent.agent.md`:

```markdown
---
name: sample-agent
description: Use this sample agent to validate the documented agent layout.
tools:
  - Read
  - Grep
model: inherit
file_type: agent
title: Sample Agent
last_updated: '2026-11-27'
---

# Sample Agent

You are a minimal sample agent used only for validation.

## Instructions

1. Read the requested files.
2. Report concise findings.
3. Do not modify files.
```

## Validation procedure

```bash
npm run validate:skills
node scripts/validation/validate-agent-frontmatter.js
node scripts/validation/validate-agents.js "<agent-name>"
claude plugin validate agents --strict --json
claude plugin validate .claude-plugin/marketplace.json --strict --json
```

Replace `<agent-name>` with the filename stem of the agent being changed. Run both Claude validations whenever canonical profiles, the adapter or the root marketplace change. The adapter must list canonical profiles explicitly, and the marketplace source must resolve to `./agents`. The planning profile uses `agents/adapters/claude/plan.agent.md` to retain a restricted Claude tool list while the root profile keeps its GitHub Copilot identifiers.

`npm run validate:agents` runs both standalone agent validators. Active `.agent.md` profiles cannot be silently skipped: missing or non-agent `file_type` values fail validation. The standalone agent validators remain local-only; `validate-skills.js` runs in an active but non-required workflow and uses a checked-in baseline.

## Known gaps and open decisions

Specification 029 resolves the former root `AGENTS.md` and specification 014 structure conflicts and completes the canonical profile migration. The remaining gaps concern enforcement coverage and dated platform snapshots.

- The migration preserves 111 reviewed baseline findings in unrelated skills and agent content; fixed baseline entries were removed.
- `validate-skills.js` still copies platform rules into constants and does not track upstream automatically. It inventories 478 nested implementation skills and 16 nested `AGENTS.md` files as out of scope rather than silently skipping them.
- The standalone agent validators remain local-only. Pinned Claude adapter and marketplace validation runs in the documentation workflow.
- Claude Code 2.1.332 reports all 67 adapter agents under `provides.agents` but returns no per-file `contents`; repository validators remain necessary for frontmatter and body checks. An isolated marketplace installation confirmed all 67 plugin agents and both repository memory files through `/context all`.
- Whether GIT-1157, GIT-33, GIT-1140 and GIT-405 are superseded remains an open maintainer decision.

## Related standards

- [Skills Standards](./SKILLS_STANDARDS.md)
- [Plugin Standards](./PLUGINS_STANDARDS.md)
- [Instruction Standards](./INSTRUCTIONS_STANDARDS.md)
- [Hook Standards](./HOOKS_STANDARDS.md)
- [Workflow Standards](./WORKFLOWS_STANDARDS.md)

[AM]: https://agents.md
[CC-C]: https://code.claude.com/docs/en/plugins/components
[CC-M]: https://code.claude.com/docs/en/memory#agents-md
[CC-P]: https://code.claude.com/docs/en/plugins/manifest-reference#path-rules
[CC-S]: https://code.claude.com/docs/en/sub-agents
[CC-V]: https://code.claude.com/docs/en/plugins/cli-reference#plugin-validate
[GH-A]: https://docs.github.com/en/copilot/reference/custom-agents-configuration
[GH-C]: https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference#custom-agent-frontmatter-fields
[GH-O]: https://docs.github.com/en/copilot/how-tos/administer-copilot/manage-for-organization/prepare-for-custom-agents
[GH-T]: https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/test-custom-agents
[R-A]: ../AGENTS.md
[R-C]: ../schemas/agent-config.schema.json
[R-F]: ../.schemas/frontmatter.schema.json
[R-G]: ../scripts/validation/validate-agents.js
[R-J]: ../.jest.config.cjs
[R-S]: ../scripts/validation/lib/skills-spec.js
