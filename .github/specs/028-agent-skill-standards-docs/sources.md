---
file_type: documentation
title: Spec 028 Source Verification (T004-T007)
description: Verified official sources for GIT-2302 / spec 028; not claiming no drift
version: 'v1.0'
last_updated: '2026-12-04'
author: LightSpeed Team
maintainer: LightSpeed Team
tags: ['spec-028', 'sources', 'standards']
status: active
owners: ['LightSpeed Team']
stability: stable
domain: governance
language: 'en-GB'
---

# Source verification (T004–T007)

**Not making assumptions; verified online (checked 2026-12-04).** Sources align with **GIT-2302**. Honest caveat: repo itself has known pre-existing baseline (`validate:agents` 30/32, etc.) and some `agents/` `*.agent.md` frontmatter issues; this records *source* rules, not repo conformance.

## T004 — Agent Skills specification

Source: <https://agentskills.io/specification> (checked 2026-12-04); `skills-ref` <https://github.com/agentskills/agentskills/tree/main/skills-ref> (non-production cross-check per source).

- Directory: `skill-name/SKILL.md` + optional `scripts/`, `references/`, `assets/`.
- `SKILL.md` = YAML frontmatter + Markdown; no body format restriction.
- **Six portable fields:** `name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`. Only `name`+`description` required.
- `name` 1–64; `a-z0-9`+hyphens; no lead/trail hyphen; **no consecutive `--`; must match parent directory**.
- `description` 1–1024; what + when + keywords. `compatibility` ≤500. `metadata` string→string. `allowed-tools` space-separated; experimental. `license`.
- Progressive disclosure; `SKILL.md` <500 lines; one-level refs.

**GIT-2302 check:** six-field portable + Claude Code extension layer (FR-003); **not `providers`**; not extra keys for claude.ai/API.

## T005 — Claude Code subagents, skills, plugins, memory

Source: **Claude Code 2.1.335** (`claude --version`, 2026-12-04); <https://code.claude.com/docs/en/sub-agents>; /skills; /plugins-reference; /plugins/marketplace-reference; /memory; /mcp; /hooks (checked 2026-12-04).

- **Subagents** `agents/*.agent.md`, `.claude/agents/`, plugin `agents/`; `name`+`description`; working instructions in `AGENTS.md`; **not discovered alone; needs plugin adapter rooted at repo root or `.claude/agents/` or plugin `agents/`+manifest list; plugin rooted at `agents/` scans `agents/agents/`.** **`agent.md`/`AGENT.md` retired.** `*.agent.md`.
- **Skills** Agent Skills + Claude Code extension (`CLAUDE_CODE_SKILL_FIELDS` in `scripts/validation/lib/skills-spec.js`); `.claude/skills`, `.claude/commands`, plugin `skills`, marketplace; custom commands merged into skills; `$ARGUMENTS`,`$ARGUMENTS[N]`,`$N`,`$name`,`${CLAUDE_*}`.
- **Plugins** `.claude-plugin/plugin.json` optional + `claude plugin validate [--strict]`; `.claude-plugin/marketplace.json`; **`.claude-plugin/` only Claude metadata; components at root.** org `.claude-plugin/marketplace.json`.
- **Memory** `CLAUDE.md`,`CLAUDE.local.md`,`.claude/CLAUDE.md`,`AGENTS.md`,`.claude/rules`,`@`,managed. **`AGENTS.md` loads by default when no `CLAUDE.md`/`CLAUDE.local.md`/`.claude/CLAUDE.md`.** With `CLAUDE.md`, only `CLAUDE.md`-family; add `@AGENTS.md` or `claude-md-and-agents-md`.
- `claude-opus-5-5`/`claude-sonnet-5-5` latest (see AI_REFERENCES); `claude-opus-4-8`/`claude-sonnet-5` legacy not latest.

**GIT-2302 check:** consistent; nothing contradicting adopted decisions. Pre-existing repo `agents/` frontmatter not counted here.

## T006 — GitHub custom agents + agents.md

Source: <https://docs.github.com/en/copilot/reference/custom-agents-configuration>; <https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent/create-custom-agents>; <https://agents.md> (checked 2026-12-04).

- `agents/*.agent.md`; `name` optional; `description` only required; `target`; `mcp-servers`; `metadata`; `infer` retired→`disable-model-invocation`+`user-invocable`; 30,000-char prompt; lowest-level-wins.
- Copilot org agents root `agents/`.
- **agents.md** open Agentic AI Foundation; root `AGENTS.md`, nested, nearest wins; not `AGENTS.local.md`/`AGENTS.override.md`/`.agents/`; `@`.

**GIT-2302 check:** `AGENTS.md`, canonical `agents/*.agent.md`, `name`+`description`, no `AGENT.md`; consistent.

## T007 — Reconciliation vs GIT-2302

**No contradiction with GIT-2302 decisions.** LightSpeed repo nuances recorded (not source changes): `CLAUDE_CODE_SKILL_FIELDS`; `validate-plugins` FOUR repo manifests + `PLUGIN_MANIFEST.json` + pilot; `status` `active/deprecated/draft`; `meta:no-changelog`; `merge=union`.

**Report on GIT-2302.** Not closing T004–T007 blindly; sources verified; no Linear write in this file. Pre-existing repo baseline not "no drift."
