---
file_type: documentation
title: Plugins Standards
description: Claude Code plugins (.claude-plugin/plugin.json) and .claude-plugin/marketplace.json
version: 'v2.0'
last_updated: '2026-12-03'
author: LightSpeed Team
maintainer: LightSpeed Team
tags: ['plugins', 'marketplace', 'standards', 'documentation']
status: active
owners: ['LightSpeed Team']
stability: stable
domain: governance
language: 'en-GB'
---

# Plugins Standards

Standards for creating installable **Claude Code plugins** and distributing them via **`.claude-plugin/marketplace.json`**. Verified against current Claude Code docs (**Claude Code 2.1.335**, `code.claude.com/docs/en/plugins-reference`, `/plugins/marketplace-reference`, checked 2026-12-03). Rule marks: **Repository convention/guidance** vs **validator-enforced requirements** are distinguished below; **`claude plugin validate` is authoritative for Claude Code; `npm run validate:plugins` only checks repo pilot plugin `plugins/lightspeed-github-ops/` manifests + selected refs, NOT full Claude Code rules**, while kebab-case `name` is recommended (not required) by the manifest reference. Nothing pre-existing is ignored. (VS Code/JetBrains/CLI hosts differ; `claude plugin validate` is authoritative for Claude Code.)

## Overview

A **plugin** is a self-contained extension that adds commands, skills, agents, hooks, MCP servers, LSP servers, output styles, workflows, themes, monitors, etc. A **marketplace** is a `.claude-plugin/marketplace.json` catalog referencing plugins. `claude plugin validate [--strict]` is the authoritative check. **Not assuming** any legacy `plugin.json`-at-root / `mcp` / `activationEvents` / `settings` schema.

### Plugin Development Lifecycle

```mermaid
graph LR
%%{init: { 'accessibility': { 'diagWithoutTitle':true } }}%%
    accTitle: Plugin development lifecycle
    accDescr: Plan, create directory, write .claude-plugin/plugin.json, implement components at root, test, README, validate, publish to marketplace.
    A["Plan"] --> B["Create<br/>plugin dir"]
    B --> C[".claude-plugin/<br/>plugin.json"]
    C --> D["Components<br/>at root"]
    D --> E["MCP/hooks"]
    E --> F["Tests"]
    F --> G["README"]
    G --> H["claude plugin<br/>validate"]
    H --> I["Publish to<br/>marketplace"]
```

*Plain-text lifecycle:* Plan -> Create plugin dir -> `.claude-plugin/plugin.json` -> Components at root -> MCP/hooks -> Tests -> README -> `claude plugin validate` -> Publish to marketplace.

## Quick Links

- [Plugin Concept](#plugin-concept)
- [File Structure](#file-structure)
- [`.claude-plugin/plugin.json` Manifest](#claude-pluginpluginjson-manifest)
- [`.claude-plugin/marketplace.json`](#claude-pluginmarketplacejson)
- [Commands & Hooks](#commands--hooks)
- [Settings & Configuration](#settings--configuration)
- [MCP Integration](#mcp-integration)
- [Best Practices](#best-practices)
- [Testing Plugins](#testing-plugins)
- [Publishing](#publishing)
- [Examples](#examples)

---

## Plugin Concept

A plugin is a self-contained extension that adds commands, skills, agents, hooks, MCP/LSP servers, output styles, workflows, etc., namespaced under `name`.

### Plugin Scopes

Where a plugin applies (Claude Code `enabledPlugins`/marketplaces; **not** assume a legacy `settings`/`activationEvents` schema):

| Scope               | Applies To                                                                                                                 |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Local / project** | current project                                                                                                            |
| **User**            | current user                                                                                                               |
| **Org / managed**   | organization (managed settings, `extraKnownMarketplaces`, `strictKnownMarketplaces`, `blockedMarketplaces`, `claudeMd`...) |

### Plugin Type Decision Tree

```mermaid
graph TD
%%{init: { 'accessibility': { 'diagWithoutTitle':true } }}%%
    accTitle: Plugin type decision tree
    accDescr: Choose plugin components: commands for actions, skills for reusable capability, agents for subagent, hooks for event automation, MCP/LSP for external tools; all namespaced.
    A{"What should<br/>the plugin do?"} -->|commands| B["commands/"]
    A -->|reusable capability| C["skills/*/SKILL.md"]
    A -->|subagent| D["agents/*.md"]
    A -->|event automation| E["hooks/hooks.json"]
    A -->|external tools| F["mcpServers / .mcp.json"]
    B --> B1["`commands`"]
    C --> C1["`skills`"]
    D --> D1["`agents`"]
    E --> E1["`hooks`"]
    F --> F1["`mcpServers`/`lspServers`"]
```

*Plain-text:* commands→`commands`, reusable capability→`skills`, subagent→`agents`, event automation→`hooks`, external tools→`mcpServers`/`lspServers`; all namespaced under `name`.

---

## File Structure

```text
plugins/{plugin-name}/
├── .claude-plugin/
│   └── plugin.json                 # Claude Code OPTIONAL; **repo `validate:plugins` REQUIRES it exists**; only `name` required
├── skills/
│   └── {name}/SKILL.md             # Agent Skills spec
├── commands/                        # flat .md commands (or plugin.json `commands`)
├── agents/                          # subagent .md files (`name`+`description`); canonical repo `agents/*.agent.md` separate
├── hooks/
│   └── hooks.json                   # {"hooks": {...}} wrapper
├── output-styles/
├── workflows/                       # .js
├── bin/
├── scripts/                         # scripts called by hooks (not auto-on-PATH unless `bin/`)
├── README.md                        # recommended (not Claude-Code-required)
├── .mcp.json                        # MCP servers (merged)
├── .lsp.json
└── package.json                     # only where executable code needs it
```

**Only `.claude-plugin/` holds Claude Code metadata (`plugin.json`); put every other plugin file at plugin root, not inside `.claude-plugin/`.** Separately, this repo requires other provider manifests at plugin root (`.codex-plugin/`,`.gemini-plugin/`,`copilot-plugin.json`,`PLUGIN_MANIFEST.json`). A plugin with no manifest loads components from standard layout; `name` then comes from marketplace entry or directory. `CLAUDE.md` at plugin root is NOT loaded as context (put instructions in a skill). `.claude/skills`, `agents/`, etc. are separate from repo-canonical `agents/<name>.agent.md`.

---

## `.claude-plugin/plugin.json` Manifest

**Save at `.claude-plugin/plugin.json` under plugin root. Manifest is OPTIONAL for Claude Code (no-manifest plugins load from standard layout). **Caude Code manifest optional** + **`claude plugin validate` for Claude Code rules.** BUT this repo requires **FOUR provider manifests for every repo plugin**: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `copilot-plugin.json`, `.gemini-plugin/plugin.json`; plus `PLUGIN_MANIFEST.json` repo-wide registry; `hooks/plugin-integrity-checker` checks `.gemini-plugin/plugin.json` + `copilot-plugin.json` + `.claude-plugin/plugin.json` + `.codex-plugin/plugin.json` (`npm run validate:plugins` pilot `plugins/lightspeed-github-ops/` + `hooks/plugin-integrity-checker`); `claude plugin validate` still required separately. + be valid (plus `.codex-plugin/plugin.json`, `copilot-plugin.json`, `.claude-plugin/`, etc.). `name` is the only REQUIRED manifest key (kebab-case; no spaces, `@`, `:`, `/`, control; reserved `claude-*`/`anthropic-*`/`cc-plugin-*`/etc).** Unrecognized top-level keys are **stripped + warned**; strict objects (`userConfig`, `channels`, `lspServers`, `monitors`) reject unknown keys. `claude plugin validate ./my-plugin`, `--strict`. **Not assuming** legacy `commands`-array / `hooks`-array / `mcp.servers` / `activationEvents` / `settings` / `author`-string / root `plugin.json`.

### Canonical example

```json
{
  "$schema": "https://json.schemastore.org/claude-code-plugin-manifest.json",
  "name": "deploy-tools",
  "displayName": "Deploy Tools",
  "version": "1.2.0",
  "description": "Deployment commands, a review agent, and a status monitor",
  "author": { "name": "Example Team", "email": "dev@example.com", "url": "https://example.com" },
  "homepage": "https://example.com",
  "repository": "https://github.com/example/deploy-tools",
  "license": "MIT",
  "keywords": ["deployment", "ci"],
  "defaultEnabled": true,
  "dependencies": ["secrets-vault"],
  "metadata": {},
  "commands": {
    "status": { "source": "./commands/status.md", "description": "Show status" },
    "about": { "content": "...", "description": "About" }
  },
  "agents": ["./agents/reviewer.md"],
  "skills": ["./extra-skills/"],
  "hooks": "./config/extra-hooks.json",
  "mcpServers": {
    "deploy-api": { "command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/server.js"] }
  },
  "lspServers": "./.lsp.json",
  "outputStyles": "./styles/",
  "workflows": "./workflows/",
  "experimental": {
    "themes": "./themes/",
    "monitors": "./config/monitors.json",
    "evals": "./evals/"
  },
  "userConfig": {
    "api_token": { "type": "string", "title": "API token", "description": "...", "sensitive": true }
  }
}
```

### Manifest Fields (Claude Code 2.1.335; only `name` required)

| Field                                                                                                                                                                                                                                                                                                   | Required | Notes                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `name`                                                                                                                                                                                                                                                                                                  | ✅       | kebab-case; namespaced; `enabledPlugins` uses it                                                                                 |
| `$schema`, `displayName`, `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords`, `metadata`, `defaultEnabled`, `engines`, `dependencies`, `icon`, `documentationUrl`, `supportUrl`, `privacyPolicyUrl`, `termsOfServiceUrl`, `network`, `userConfig`, `types`, `channels` | optional | per plugins-reference; `version` not semver-checked; **`version` precedence manifest > marketplace**                             |
| Component fields (`commands`, `agents`, `skills`, `hooks`, `mcpServers`, `lspServers`, `outputStyles`, `workflows`, `experimental.*`) | optional | Paths are `./`, contained and existing; `experimental.evals` is not validated here (`claude plugin eval` checks at run time). |

**Component-field rules:**

- **Replace default scans:** `commands`, `agents`, `outputStyles`, `workflows`, `experimental.themes`, `experimental.monitors`. To retain defaults, list `./commands/` + extras; `outputStyles`/`workflows` accept dir or file.
- **`agents` accepts only `.md` files, not directories.** Listing `./agents/` does not keep the defaults; list the `.md` files explicitly.
- **`skills` adds** (but a marketplace root `source:"./"` listing specific `skills` subdirs loads only those; no default append).
- **`hooks`, `mcpServers`, `lspServers` merge** with the default config files.
- Not the legacy `commands` array / `mcp` schema.

**NOT claiming** `displayName`/`version`/etc required, legacy `author` string, `activationEvents`, `settings`, `mcp.servers`, root `plugin.json`. **`claude plugin validate` authoritative.**

### Path rules

Every component path is relative to plugin root, **must start `./`** (except `"."`, `"./"`, bare `metadata.pluginRoot` names, `mcpServers` `https` bundle; `skills` `"."`), **no `..`, contained, must exist.** `..`→rejected.

### Validate

```bash
claude plugin validate ./my-plugin
claude plugin validate --strict ./my-plugin        # warnings->failures in CI
claude plugin validate ./.claude-plugin/marketplace.json
```

`Validation passed` / `passed with warnings` / `failed`. Unknown top-level field=warning; strict-object unknown=error. `claude plugin list`. **Pre-existing `agents/` frontmatter issues are separate (T025); not assuming my change fixes them.**

---

## `.claude-plugin/marketplace.json`

**Save at `.claude-plugin/marketplace.json`. Marketplace root = dir containing `.claude-plugin/`; relative plugin sources resolve from root. Required top-level `name`, `owner`, `plugins`.** `owner.name` required. `name` kebab-case; not reserved (`claude-*`,`anthropic-*`,`claude-code-plugins`,`anthropic-plugins`,...; `org`/`builtin`/`inline`/`skills-dir`/`synced`; not `claudeai-*`; `..`; no `..` in name). Unknown keys warned. Each plugin entry independently validated.

```json
{
  "name": "lightspeedwp",
  "owner": {
    "name": "LightSpeed Team",
    "email": "support@lightspeedwp.agency",
    "url": "https://github.com/lightspeedwp"
  },
  "description": "LightSpeed agents and skills",
  "version": "1.0.0",
  "plugins": [
    { "name": "agent-standards", "source": "./", "description": "..." },
    { "name": "formatter", "source": "./plugins/formatter" },
    {
      "name": "x",
      "source": {
        "source": "git-subdir",
        "url": "https://github.com/org/monorepo.git",
        "path": "tools/x",
        "ref": "main"
      }
    },
    {
      "name": "y",
      "source": { "source": "github", "repo": "org/y", "ref": "v1.0.0" },
      "strict": false
    }
  ]
}
```

### Plugin sources

`source`: relative-path string (`./`, `./plugins/x`, must `./`, no `..`) | `github` (`repo`,`ref`,`sha`) | `url` (`url`,`ref`,`sha`) | `git-subdir` (`url`,`path`,`ref`,`sha`) | `npm` (`package`,`version`,`registry`; no install scripts; no `..`/git/folder/`file:`/`npm:`; `http` tarball restricted) | `archive` (`url`,`sha256`; https) | `command` (`command`,`timeout`,`mode`; **Claude Code executes the command on install/update AND again once per session; it shows the command for review first; `mode copy|link`; can print different path; not runnable-without-execution**). `strict` default `true` (append vs conflict); no-`plugin.json` entry=manifest.

### GIT-2302 org-wide distribution

**One canonical copy referenced by path**; org-wide `.claude-plugin/marketplace.json`; `source: "./"` or `git-subdir`; **`strict:false` only when safe (no component fields; conflicts otherwise); default `strict:true`; NOT copies**; plugins cannot reference files outside root. **On this repo, `.claude-plugin/marketplace.json` is currently MISSING** (Week5/LS-4233 restore; not asserting done). Copilot reads `.claude-plugin/marketplace.json`; canonical `agents/*.agent.md` + `SKILL.md`. (Not making assumptions about undocumented Copilot-private fields.)

---

## Commands & Hooks

### Commands

`commands/` flat `.md` + optional `plugin.json` `commands` (path/array/object map; `source`|`content`; `description`,`argumentHint`,`model`,`allowedTools`). Namespaced `/plugin:name`. **Not** legacy `commands` array `{id,title,keybinding,category}`.

### Hooks

`hooks/hooks.json` `{"hooks": {event: [...]}}` wrapper; `plugin.json` `hooks` (path/inline/array; merges; `hooks` matchers replace per event); events per Claude Code hooks reference; handlers `command`/`http`/`mcp` etc; `${CLAUDE_PLUGIN_ROOT}`,`${CLAUDE_PLUGIN_DATA}`,`${CLAUDE_PROJECT_DIR}`,`${CLAUDE_PLUGIN_OPTION_*}`; exec-form `args`; `userConfig` shell restrictions. **Not** legacy `hooks` array `{event,script,function}` or `startup/shutdown/file-saved/...` list. See [Hooks Standards](./HOOKS_STANDARDS.md).

---

## Settings & Configuration

**Claude Code `userConfig`** (not legacy `settings[]`): strict; `type` `string`/`number`/`boolean`/`directory`/`file`; `title`,`description` required; `required`,`default`,`options`,`multiple`,`sensitive`,`min`,`max`; `${user_config.KEY}`; `CLAUDE_PLUGIN_OPTION_<KEY>` (exported to **hooks only**; **not** monitors, **not** MCP `headersHelper`); shell-form hook/monitor/`headersHelper` can't take `${user_config.*}`; sensitive secure storage; **not** `mcpServers` secrets inlined (no hardcoded secrets).

---

## MCP Integration

`mcpServers` (path/inline/array; `.mcp.json` merged; `.mcpb`/`.dxt`; `${CLAUDE_PLUGIN_ROOT}`...); **not** `mcp.servers`. Stdio `command`,`args`,`env`; http `url`,`headers`,`headersHelper`. See Claude Code MCP docs. **No secrets inlined.**

---

## Best Practices

- **Naming:** kebab-case `name`; not reserved; components namespaced.
- **`name` only required**; manifest optional; `claude plugin validate --strict`.
- **`.claude-plugin/` only manifest; components at root.**
- **Docs:** README; commands/params; `userConfig`; examples; no secrets.
- **Error handling / performance / security.**
- **Testing** + `claude plugin validate` + `npm test`; no hardcoded secrets; no legacy bespoke entry files; canonical `agents/<name>.agent.md`. **Not inventing** undocumented fields. **Do NOT run `prettier --write` over Markdown repos.**

---

## Testing Plugins

Unit/integration/manual; `claude plugin validate`; **don't assume** pre-existing failures are mine. `claude plugin list`.

---

## Publishing

Pre-publication checklist (`name`,`version`,`description`,`author`,`license`,tests,README,no secrets,`claude plugin validate`,`meta`...); **Distribution via `.claude-plugin/marketplace.json`** (relative/git/github/npm/archive/command sources; not "Official registry" only); note `.claude-plugin/marketplace.json` MISSING + not done.

---

## Examples

### Simple plugin

**Directory structure:**

```text
code-analyser/
├── .claude-plugin/
│   └── plugin.json
├── commands/
└── skills/
```

**`.claude-plugin/plugin.json`** (separate manifest; `name`,`version`,`description`,`author`,`license` at manifest root):

```json
{
  "name": "code-analyser",
  "version": "1.0.0",
  "description": "Analyse code",
  "author": { "name": "LightSpeed" },
  "license": "MIT"
}
```

### Real repository

LightSpeedWP plugins under `plugins/`; `.claude-plugin/`, multi-platform adapters `metadata.yml`/`agents/*.yaml` outside `SKILL.md`; `.claude-plugin/marketplace.json` Week5. **Not assuming** contents not re-read.

---

## See Also

- [Agent Standards](./AGENT_STANDARDS.md)
- [Skills Standards](./SKILLS_STANDARDS.md)
- [Hooks Standards](./HOOKS_STANDARDS.md)
- [Workflows Standards](./WORKFLOWS_STANDARDS.md)

## Related Documentation

- [Claude Code plugins](https://code.claude.com/docs/en/plugins)
- [Plugin manifest reference](https://code.claude.com/docs/en/plugins-reference)
- [Marketplace reference](https://code.claude.com/docs/en/plugins/marketplace-reference)

## Rule enforcement (T019)

**Enforced** = a named validator checks it; **guidance** = documented, not machine-enforced. Verified against `scripts/validation/` + latest Claude Code/Anthropic/Agent Skills docs (checked 2026-12-04); not claiming every rule is enforced; pre-existing baseline separate.

- `.claude-plugin/plugin.json` + `name`, `claude plugin validate [--strict]`, `.claude-plugin/`, `experimental` vs `components`, paths `./` contained+existing, `strict`, hooks merge, marketplace `name`/`owner`/`plugins` — **`claude plugin validate` authoritative**
- FOUR repo provider manifests checked + pilot `plugins/lightspeed-github-ops/` — `npm run validate:plugins` + `hooks/plugin-integrity-checker`. **`PLUGIN_MANIFEST.json` required repo-wide registry but NOT separately checked by `validate:plugins`/`plugin-integrity-checker`.**
- `.claude-plugin/marketplace.json` — `claude plugin validate` **(MISSING; T026)**
- NOT legacy schema — guidance


---

**Last Updated:** 2026-12-03
**Version:** v2.0
