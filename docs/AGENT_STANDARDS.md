---
file_type: documentation
title: Agent Standards
description: Canonical standards for organisation agent profiles and optional implementation folders in LightSpeedWP repositories.
version: 'v2.13'
last_updated: '2026-12-06'
author: LightSpeed Team
maintainer: LightSpeed Team
tags: ['agents', 'skills', 'standards', 'documentation']
status: active
owners: ['LightSpeed Team']
stability: stable
domain: governance
language: 'en-GB'
---

# Agent Standards

> **Structure authority**: The structure adopted on [GIT-2302](https://linear.app/lightspeedwp/issue/GIT-2302) and delivered by GIT-3041. Every active agent has one canonical root `agents/<name>.agent.md` profile. Working instructions live in root `AGENTS.md`. `agents/<name>/` implementation folders are optional. Legacy bespoke entry-file names and required-provider fields are retired; see [Superseded terms](#superseded-terms).

This document sets the **target** structure for agents in `lightspeedwp/.github`. Rule marks: **Enforced** by a named validator, or **Guidance only**. Where the repository does not yet conform, that is recorded as a gap in the validation work (specification 028, T020/T025), not hidden here. Official sources and check dates are in [Sources](#sources).

## Canonical layout

```text
agents/
├── <name>.agent.md     # Canonical profile, one per active agent (required)
├── <name>/             # Implementation folder: required for agents with executable code, optional supporting assets otherwise
│   ├── skills/         # Agent-specific skills
│   ├── tests/          # or __tests__/
│   ├── package.json    # Only where executable code needs it
│   ├── CHANGELOG.md    # Only where executable code needs it
│   └── README.md       # Only where executable code needs it
└── registry.json       # Consolidated registry (generated)
```

A profile-only agent needs no implementation folder and no supporting files. **Guidance only** — no validator requires a folder, and no validator yet forbids the optional parts (gap for T020).

## The canonical profile

One Markdown file at the root of `agents/` with YAML frontmatter followed by the agent's working prompt. Real, verified example file: `agents/mode-thinking.agent.md`, which passes `npm run validate:agents`. All 32 root profiles pass `npm run validate:agents` (32 of 32, checked 2026-12-06 after this change set's metadata fixes); `agents/specification.agent.md` once failed because it lacked `file_type` and now carries it. The YAML below is a **simplified canonical shape**, not a verbatim copy.

```yaml
---
name: Thinking Mode
description: Autonomous problem-solving agent with deep research and validation.
title: Thinking Mode
file_type: agent
last_updated: '2026-09-22'
tools:
  - read
  - search
  - edit
  - execute
---
# Thinking Mode
Research the problem, implement iteratively, and verify rigorously.
```

### Platform fields

These come from the platform (GitHub Copilot / Claude Code), not from this repository.

| Field         | Required                           | Notes                                                                                                                                                                |
| ------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | Claude Code: yes; GitHub: optional | Unique; at most 256 characters; cannot contain `:`.                                                                                                                  |
| `description` | Yes on both                        | The only field GitHub requires. Claude Code warns when combined subagent descriptions exceed 15,000 tokens.                                                          |
| `tools`       | No                                 | Write as a **YAML list**. Both platforms accept a comma-separated string, but repository validators reject the string form.                                          |
| `model`       | No                                 | Omit to inherit the default. Names differ per host (`sonnet` is a Claude Code alias; Copilot lists identifiers such as `claude-sonnet-5`), so profiles here omit it. |

Claude Code supports further optional fields (`disallowedTools`, `permissionMode`, `mcpServers`, `hooks`, `skills`, `memory`, `maxTurns`, `isolation`, `background`, and others); GitHub supports `target`, `disable-model-invocation`, `user-invocable`, `mcp-servers`, `metadata`. Use only fields both platforms can read unless a platform-specific field is intentional. `tools` as a list is **Enforced** by `scripts/validation/validate-agent-frontmatter.js` against `.schemas/frontmatter.schema.json`; the rest are **Guidance only** (gap for T020). On GitHub, tool aliases are `execute`, `read`, `edit`, `search`, `agent`, `web`, `todo`; all unrecognized tool names are ignored, and repository validators check list form, not alias values.

### Repository governance fields

This repository's documentation standards require `file_type`, `title`, and `last_updated` written as an ISO date (`YYYY-MM-DD`); set `file_type: agent`. These come from LightSpeedWP, not from either platform. `npm run validate:agents` (`validate-agent-frontmatter.js`) **enforces** `file_type: agent` plus the shared schema; `npm run validate:frontmatter` (`validate-frontmatter.js`) applies the shared schema and per-type required fields (the `agent` type requires `file_type`, `name`, `description`, and the schema lists `last_updated` in an agent branch). The precise required-field set differs by file type. All 32 root profiles now pass `npm run validate:agents` (32 of 32, checked 2026-12-06; at the merge base 30 failed, most for a missing `file_type`), but repo-wide frontmatter still has baseline gaps outside `agents/`; those are recorded (T020/T025), and this document does not claim every file in the repository conforms.

### GitHub differences

- `name` is optional and only `description` is required.
- `target` selects `vscode` or `github-copilot`; unset means both.
- `mcp-servers` and `metadata` exist on GitHub but not in VS Code or other IDE agents.
- `infer` is retired; use `disable-model-invocation` and `user-invocable`.
- The prompt below the frontmatter is limited to **30,000 characters**.
- On a name conflict, the lowest level wins: repository overrides organisation, which overrides enterprise.

Source: [Custom agents configuration](https://docs.github.com/en/copilot/reference/custom-agents-configuration), checked 2026-12-02. **Guidance only** — no repository validator checks these (gap for T020).

### Claude Code differences

- `name` and `description` are the only required frontmatter fields.
- `tools` accepts a comma-separated string or a YAML list; the repository requires the list.
- Claude Code discovers agents in `.claude/agents/`, `~/.claude/agents/`, and plugin `agents/`; it does not discover this repository's root `agents/` directly, so a plugin adapter rooted at `agents/` is required (GIT-3041).
- `claude plugin validate --strict` checks an agents directory or plugin; it complements `validate-agent-frontmatter.js` and does not replace it.

Source: [Create custom subagents](https://code.claude.com/docs/en/sub-agents), checked 2026-12-02. **Guidance only** — recorded for the validation work (T025).

### Name every tool

A profile lists the tools it needs by name, in the Claude Code form (`mcp__server__tool`) and the Copilot form (`server/tool`); it uses no wildcard (`*`, `server/*`, `mcp__server__*`) and no bare server entry (`github`, `mcp__github`), each of which grants a whole server. A wildcard grants whatever a server exposes today and whatever a later release adds, so a pinned-version bump could widen a profile without a profile review, and `github/*` would reach the merge tool. `tests/js/agent-tools-policy.test.js` rejects any entry containing `*` and any bare server entry. A profile that lists a Claude Code tool also lists its Copilot alias: `Read` with `read`, `Grep` and `Glob` with `search`, `Edit` and `Write` with `edit`, `Bash` with `execute`, `WebFetch` with `web`, and `Agent` with `agent`. This is **repository policy** for all eight pairings, so one profile reads the same on both platforms; it is not a platform requirement. GitHub's tool-alias table lists `Read`, `Grep`, `Glob`, `Edit`, `Write`, `Bash` and `WebFetch` as compatible aliases of the Copilot names, and aliases are case-insensitive, so `Agent` already matches `agent`; no pairing is missing a capability on Copilot, with one platform limit: GitHub lists `web` as not currently applicable to Copilot in the cloud, so a profile that relies on `WebFetch` or `web` cannot assume web access there. Source: GitHub custom-agents configuration reference, checked 2026-12-06. An alias or a member of its tool set, such as `edit/editFiles`, counts; names compare without case, and the Claude Code spelling alone never satisfies the check, because Copilot would read `Read` and `read` as one word. `tests/js/agent-tools-policy.test.js` enforces this for every root profile. Tool names come from each server's own documentation at the version the profile pins; a name a server does not register is ignored, which silently removes that tool, so re-check the names when the pin changes.

### Merging stays with a human

No profile holds a merge tool (`merge_pull_request`, bare, `mcp__github__` or `github/`) or a wildcard that reaches one (`*`, `mcp__github__*`, `github/*`); `tests/js/agent-tools-policy.test.js` enforces both for every root profile. `.vscode/mcp.json` also asks the GitHub server never to offer `merge_pull_request` (the `X-MCP-Exclude-Tools` header, which takes precedence over toolsets and individual tools), so it holds for every agent using that configuration. A profile with a shell (Dev, QA and others) can still run `gh pr merge`, and `tools` cannot limit a shell to named commands.

Branch protection with a required human review is a human **approval** gate, not a human-only merge: once the review is given and the checks pass, any credential that may merge can merge. So also keep the credentials an agent session runs with free of merge rights on the protected branches. For a local control in Claude Code, add a `Bash(gh pr merge *)` deny rule to the user's settings; deny rules apply to subagents, but they match command text only and are not a security boundary.

Sources: the [Claude Code permissions documentation](https://code.claude.com/docs/en/permissions) and the [GitHub MCP server configuration documentation](https://github.com/github/github-mcp-server/blob/main/docs/server-configuration.md), checked 2026-12-06. **Guidance only**, as no repository validator inspects branch protection or token rights.

### Write scope for Task Researcher and Task Planner

Both profiles need a file-writing tool to produce their documents, and `tools` cannot limit `Edit` or `Write` to a path. `.claude/hooks/restrict-agent-writes.mjs`, registered as a PreToolUse hook in `.claude/settings.json`, supplies the boundary: when the calling subagent is one of them, an edit tool is refused (exit 2) unless the path lies inside `.copilot-tracking/`. It keys on the hook input `agent_type`, which a run on 2026-12-06 showed to be the profile's `name` ("Task Researcher Instructions"); A plugin subagent reports a scoped identity such as `my-plugin:task-planner`, so the hook matches the part after the last `:`, and it resolves symbolic links before comparing paths so a link inside `.copilot-tracking/` cannot lead a write out of it; a dangling link (no target to check) is refused. The hook is registered with `onFailure: "block"`, which needs Claude Code v2.1.295 or later: from that version, if Node or the script cannot run, the matched edits are refused instead of passing unchecked; before it the field is ignored and a missing Node lets the edits through, so treat v2.1.295 as the minimum client for this limit. The plugin ships agent profiles only, not hooks, so an installed copy of these two profiles keeps the write limit as instruction text only; it is advisory there. `tests/js/restrict-agent-writes-hook.test.js` covers traversal, absolute paths, scoped names, links and dangling links. **Limits:** it protects sessions in this repository only (a plugin consumer does not receive repository settings), it does not constrain a shell, and on Claude Code before v2.1.295 it fails open if Node is missing (from v2.1.295 `onFailure: "block"` refuses the edit instead).

## Working instructions

Working instructions live in root `AGENTS.md`, an open format stewarded by the Agentic AI Foundation. The nearest `AGENTS.md` to the edited file wins; an optional nested copy may sit inside an implementation folder. `CLAUDE.md` imports the root file so Claude Code reads shared instructions. The retired bespoke legacy entry file is not used; working instructions live in `AGENTS.md`. **Guidance only** — no validator checks the instruction hierarchy (gap for T020).

Source: [AGENTS.md](https://agents.md/), checked 2026-12-02.

## Skills, hooks and workflows

- A skill is a directory with a `SKILL.md` entrypoint following the Agent Skills specification; see [Skills Standards](./SKILLS_STANDARDS.md). Skills may be shared from root `skills/` or bundled in an implementation folder. Each skill referenced by a profile must exist. **Enforced** by `npm run validate:skills` (`scripts/validation/validate-skills.js`).
- Hooks and workflows are referenced by name from a profile; see [Hooks Standards](./HOOKS_STANDARDS.md) and [Workflows Standards](./WORKFLOWS_STANDARDS.md). **Guidance only** until a validator resolves the references (gap for T020).
- Tests for implementation code live in `tests/` or `__tests__/`; both are matched by `.jest.config.cjs`. **Enforced** by `npm run validate:structure` (`scripts/validation/validate-structure.js`).

## Rule enforcement

| Rule                                                                                                                                          | Status                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Canonical `agents/<name>.agent.md` profile, one per active agent                                                                              | Partly enforced — `validate-agent-frontmatter.js` scans and validates; "exactly one per active agent" tracked as a gap (T020)                                                                                                                                                              |
| Profile frontmatter parses; `tools` is a YAML list; `file_type: agent`                                                                        | Enforced — `npm run validate:agents` / `npm run validate:frontmatter`                                                                                                                                                                                                                      |
| Repository `file_type`, `title`, `last_updated` (ISO `YYYY-MM-DD`)                                                                            | Partly enforced — `npm run validate:frontmatter` applies schema + per-type required; `npm run validate:agents` requires `file_type: agent`; all 32 root profiles pass `validate:agents` (30 failed at the merge base); the repo-wide conformance gap outside `agents/` remains (T020/T025) |
| Implementation folder optional; where an agent ships executable code it lives there, and profile-only agents may keep supporting assets there | Guidance only (gap for T020)                                                                                                                                                                                                                                                               |
| Skills referenced by a profile exist and use `SKILL.md`                                                                                       | Enforced — `npm run validate:skills`                                                                                                                                                                                                                                                       |
| Working instructions in `AGENTS.md`; legacy entry file retired                                                                                | Guidance only (gap for T020)                                                                                                                                                                                                                                                               |
| Platform-specific GitHub / Claude Code field differences                                                                                      | Guidance only (gap for T020/T025)                                                                                                                                                                                                                                                          |

Rules checked by nothing are recorded as gaps for the validation work (T020), not described as enforced. A CI check running `claude plugin validate --strict` against a pinned Claude Code version is a requirement of that work (T026), not of this document.

## Validation

```bash
npm run validate:agents        # validate-agent-frontmatter.js
npm run validate:frontmatter   # validate-frontmatter.js
npm run validate:structure     # validate-structure.js
npm run validate:skills        # validate-skills.js
npm run lint:md                # markdownlint-cli2
```

`claude plugin validate --strict` checks agents and plugins against current platform rules; it does not replace the repository validators. A file a validator skips has not passed — record it as a gap, do not assume success. `npm run validate:all` runs the full set.

## Sources

| Source                                                                                                         | Checked               |
| -------------------------------------------------------------------------------------------------------------- | --------------------- |
| [GitHub custom agents configuration](https://docs.github.com/en/copilot/reference/custom-agents-configuration) | 2026-12-02            |
| [Claude Code subagents](https://code.claude.com/docs/en/sub-agents)                                            | 2026-12-02            |
| [AGENTS.md](https://agents.md/)                                                                                | 2026-12-02            |
| [Agent Skills specification](https://agentskills.io/specification)                                             | 2026-09-23 (GIT-2302) |
| [Specification 028](./../.github/specs/028-agent-skill-standards-docs/spec.md)                                 | 2026-11-25            |

## Superseded terms

The following are retained in this document as a clearly marked history note only; they are not requirements: `AGENT.md`, `agent.md`, `providers` as a required field, `version` as a required agent field, and `.js` skill files as the skill format. Earlier revisions described a seven-component folder and a specification-plus-implementation file pair. Those layouts were superseded by GIT-2302 and GIT-3041. The formal superseded-term sweep (spec 028 T018) checks `AGENT\.md`, `agent\.md`, and `providers` as a required field.

## Related documentation

- [Skills Standards](./SKILLS_STANDARDS.md)
- [Hooks Standards](./HOOKS_STANDARDS.md)
- [Workflows Standards](./WORKFLOWS_STANDARDS.md)
- [Instructions Standards](./INSTRUCTIONS_STANDARDS.md)
- [Plugins Standards](./PLUGINS_STANDARDS.md)
- [AGENTS.md](../AGENTS.md)

## Rule enforcement (T019)

**Enforced** = a named validator checks it; **guidance** = documented, not machine-enforced. Verified against `scripts/validation/` + latest Claude Code/Anthropic/Agent Skills docs (checked 2026-12-04); not claiming every rule is enforced; pre-existing baseline separate.

- canonical `agents/<name>.agent.md` + `name`+`description` — `npm run validate:agents` (`validate-agent-frontmatter.js`)
- repo `file_type`/`title`/`last_updated` + schema — `npm run validate:frontmatter`
- `tools` YAML list + `file_type: agent` — `validate-agent-frontmatter.js` + `.schemas/frontmatter.schema.json`
- `AGENTS.md` for working instructions; legacy bespoke entry file retired; canonical `agents/<name>.agent.md`. **Enforced**: `validate-skills.js` reads `AGENTS.md`; `validate-structure.js`. **Guidance-only**: `AGENTS.md`-vs-`CLAUDE.md` Claude Code loading + instruction hierarchy + `@AGENTS.md`.
