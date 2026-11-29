---
title: "LightSpeed Global AI Rules"
description: "Organisation-wide AI agent rules, coding standards, and contribution guidelines for all LightSpeed WordPress projects."
version: "v1.1"
last_updated: "2026-11-29"
file_type: "agents-index"
maintainer: "LightSpeed Team"
authors: ["LightSpeed Team"]
license: "GPL-3.0"
tags: ["agents", "ai", "coding-standards", "governance", "wordpress"]
domain: "governance"
stability: "stable"
---

# LightSpeed – Global AI Rules (AGENTS.md)

- Use UK English; optimise for clarity, scalability, maintainability and profitable outcomes.
- Prefer minimal, modular solutions; justify heavier tools with return on investment and maintenance cost.
- Follow WordPress Coding Standards (CSS, HTML, JavaScript, PHP) and inline‑documentation standards at all times.
- All code changes must include lint fixes, relevant tests and a short rationale summarising the change.
- Before creating or pushing branch changes, verify the target branch already exists and matches the PR branch; never create a new remote branch when the work is intended for an existing pull request.
- Any new scripts, modules, or utilities must have related tests in a `tests/` or `__tests__/` folder next to the code they cover. By default `testMatch` in `.jest.config.cjs` runs `*.test.js`, `*.test.ts`, `*.test.mjs` and `*.test.cjs` files in either folder, except the suites listed in `testPathIgnorePatterns`. A CommonJS suite written for `node:test` is listed there and runs through `npm run test:cjs-node` instead; a suite that only tests mocks is excluded until it is rewritten, and runs nowhere. Keep the smallest focused coverage that exercises the changed behaviour.
- Never output secrets. Treat production and customer data as sensitive. Follow the OWASP top 10 for web security.
- Accessibility and performance are non‑negotiable; highlight potential issues during reviews.
- Prefer `theme.json` and block components over bespoke code when feasible to avoid vendor lock‑in.
- When unsure, propose safe defaults and ask **one** focused question to clarify requirements.
- Core instructions consolidated: see `instructions/{languages,documentation-formats,quality-assurance,automation,community-standards}.instructions.md` (mapping in `docs/MIGRATION_GUIDE.md`).

## Agent Directory

- Canonical agent profiles are root `agents/<name>.agent.md`; each profile is the single source of truth for one agent.
- Optional `agents/<name>/` implementation folders hold code, tests, configuration and supporting documentation. A profile-only agent does not require an implementation folder or a code/spec pair.
- Shared working instructions belong in `AGENTS.md` and must not be duplicated in individual profiles.
- Browse the generated [Agent Catalogue](https://github.com/lightspeedwp/.github/blob/develop/docs/AGENT-INDEX.md) and follow the [Agent Standards](https://github.com/lightspeedwp/.github/blob/develop/docs/AGENT_STANDARDS.md) before creating or changing an agent.
- All contributors must follow the org [Coding Standards](instructions/coding-standards.instructions.md).

## Agent Test Status

| Agent | Tests | Notes                        |
| ----- | ----- | ---------------------------- |
| *TBD* | ⏳    | Awaiting test implementation |

> **Note:** Tests are required for implementation code, not for every profile. As agents are developed and tested, this table will be updated with their status. ✅ indicates passing tests, ❌ indicates failing tests, and ⏳ indicates tests pending implementation.

---

## Repository Scripts Organisation (CRITICAL)

**ALL repository scripts MUST be placed in `scripts/` at the root, NOT in `.github/scripts/`.**

### Correct Script Locations

```text
✅ scripts/automation/        - Automation and workflow scripts
✅ scripts/metrics/           - Metrics collection and analysis
✅ scripts/telemetry/         - Telemetry instrumentation
✅ scripts/release/           - Release preparation and validation
✅ scripts/validation/        - Validation and linting scripts
✅ scripts/badges/            - Badge generation scripts
✅ scripts/agents/            - Agent runner scripts
✅ scripts/workflows/         - Agentic workflow orchestration

❌ .github/scripts/           - DO NOT CREATE - Reserved for GitHub governance only
```

### The ONLY Exception

- `.github/agentic-workflows/` - Agent specifications for repository governance automation

Website browser-specific JavaScript belongs in `website/src/scripts/` (the site's own source tree), not under `.github/`.

### Why This Matters

- `.github/` is for **GitHub-native governance files** (templates, workflows, configs)
- `scripts/` is for **executable code** that powers the repository
- Mixing these creates confusion about file ownership and purpose
- Import paths become inconsistent when scripts are in the wrong location

### Enforcement

When creating any new script:

1. **Check the script type**: Is it automation, metrics, telemetry, release, etc.?
2. **Place in correct subfolder**: `scripts/{category}/script-name.js`
3. **Known exception**: `.github/agentic-workflows/` (repo governance agents)
4. **Never use `.github/scripts/`** - This directory should not exist for new work
5. **Update imports**: Ensure all imports use correct paths from `scripts/`

### Quick Reference

| You're Creating | Put It In | NOT In |
| --- | --- | --- |
| A telemetry client | `scripts/telemetry/` | ~~`.github/scripts/telemetry/`~~ |
| An automation script | `scripts/automation/` | ~~`.github/scripts/automation/`~~ |
| A metrics collector | `scripts/metrics/` | ~~`.github/scripts/metrics/`~~ |
| A release validator | `scripts/release/` | ~~`.github/scripts/release/`~~ |
| A workflow orchestrator | `scripts/workflows/` | ~~`.github/scripts/workflows/`~~ |
| Website JS (browser) | `website/src/scripts/` | ~~`.github/website/src/scripts/`~~ |

## Branch Naming Governance (CRITICAL) — Non-Negotiable

**⚠️ ALL branches MUST follow this pattern:** `{type}/{scope}-{title}`

**This is a non-negotiable constraint enforced globally across all LightSpeed projects.** Branch naming determines PR template routing, GitHub Actions workflow assignment, validation checks, and downstream automation. Violations break critical systems.

### The Rule (Absolute)

✅ **MUST use**:

- `feat/governance-audit-implementation`
- `fix/pr-template-routing-bug`
- `docs/branching-strategy-guide`
- `audit/security-review-2026`
- `refactor/api-response-structure`

❌ **NEVER use** (FORBIDDEN prefixes):

- `claude/something` — Reserved for Claude Code internal sessions
- `copilot/something` — Reserved for GitHub Copilot integration
- `openai/something` — Reserved for OpenAI integration
- `feature/...` — Use `feat/` instead
- Bare names without prefix — Always use `{type}/`

### Allowed Type Values (Use Exactly)

| Type | Purpose | Example |
|------|---------|---------|
| `feat` | New feature | `feat/user-preferences-panel` |
| `fix` | Bug fix | `fix/authentication-timeout` |
| `hotfix` | Urgent production fix | `hotfix/critical-security-patch` |
| `release` | Release branch | `release/v1.0.0` |
| `refactor` | Code refactoring | `refactor/api-response-structure` |
| `chore` | Maintenance, no code changes | `chore/dependency-updates` |
| `task` | Scoped unit of work (often project/epic-bound) | `task/authentication-refactor` |
| `doc` | Single documentation change | `doc/readme-typo-fix` |
| `docs` | Documentation | `docs/branching-strategy-guide` |
| `test` | Tests, test infrastructure | `test/integration-test-suite` |
| `perf` | Performance improvements | `perf/query-optimization` |
| `ci` | CI/CD, pipelines | `ci/github-actions-workflow` |
| `build` | Build system, package changes | `build/webpack-config-update` |
| `deps` | Dependency updates | `deps/upgrade-npm-packages` |
| `security` | Security fixes | `security/xss-vulnerability-fix` |
| `revert` | Revert previous commit | `revert/pr-2345-bad-merge` |
| `research` | Research, investigation | `research/performance-benchmarks` |
| `design` | Design system, UI | `design/button-component-update` |
| `a11y` | Accessibility | `a11y/wcag-compliance-audit` |
| `ux` | User experience | `ux/form-validation-feedback` |
| `i18n` | Internationalization | `i18n/german-translation-pack` |
| `ops` | Operations, deployment | `ops/database-migration-script` |
| `proto` | Prototype, experimental | `proto/new-caching-strategy` |
| `ds` | Design system | `ds/component-library-update` |
| `api` | API changes | `api/rest-endpoint-versioning` |
| `schema` | Data schema | `schema/user-model-changes` |
| `telemetry` | Analytics, monitoring | `telemetry/event-tracking-setup` |
| `content` | Content changes | `content/blog-post-updates` |
| `seo` | SEO optimizations | `seo/meta-tag-improvements` |
| `config` | Configuration | `config/environment-variables` |
| `migrate` | Data/schema migrations | `migrate/user-table-migration` |
| `qa` | QA processes | `qa/test-automation-framework` |
| `uat` | User acceptance testing | `uat/staging-validation-suite` |
| `audit` | Audit, compliance, review | `audit/security-code-review` |
| `codex` | Code generation, AI-assisted | `codex/auto-documentation-tool` |
| `aiops` | AI operations | `aiops/model-monitoring-update` |
| `automation` | Workflow automation | `automation/issue-routing-update` |
| `epic` | Multi-part initiative | `epic/platform-modernisation` |

### Consequences of Non-Compliance

Incorrect branch names cause **cascading failures**:

1. **PR template routing fails** — Wrong template selected, team cannot see full PR context
2. **GitHub Actions workflows skip** — Validation and automation bypassed
3. **Validation checks fail** — Branch name validation rejects invalid prefixes
4. **Downstream automation breaks** — Release, metrics, and labeling workflows fail
5. **Manual fixes required** — You must delete PR, rename branch, recreate PR (wasted time and CI credits)

### Before You Push (Mandatory)

```bash
npm run validate:branch-name -- --branch <your-branch>
```

**Expected output:**

```
Branch '{your-branch}' matches the repository branching strategy.
```

If validation fails, rename your branch before pushing.

### Complete Reference & 38 Allowed Types

- **Authority:** the branch-type table in this section and the canonical validator (38 types, full consequences and examples)
- **Canonical list:** [scripts/validation/validate-branch-name.cjs](scripts/validation/validate-branch-name.cjs) — the validator is the single source of truth for the 38 authorised types
- **Detailed rules:** [instructions/branch-naming.instructions.md](instructions/branch-naming.instructions.md)
- **Strategy guide:** [docs/BRANCHING_STRATEGY.md](docs/BRANCHING_STRATEGY.md)
- **Copilot notes:** [.github/custom-instructions.md](.github/custom-instructions.md)

---

## Contribution Guidelines & Indexes

| Area                      | File Reference                                                                                                                 | Notes / Usage                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| **Coding Standards**      | [instructions/coding-standards.instructions.md](instructions/coding-standards.instructions.md)                 | Unified standards for all code                                |
| **File Organisation**     | [instructions/file-organisation.instructions.md](instructions/file-organisation.instructions.md) | Where to create reports, tasks, and project files (CRITICAL)  |
| **Quality Assurance**     | [instructions/quality-assurance.instructions.md](instructions/quality-assurance.instructions.md)               | Testing pyramid, Jest, coverage, CI/CD (3 files consolidated) |
| **Languages & Linting**   | [instructions/languages.instructions.md](instructions/languages.instructions.md)                               | JS/TS, JSON, YAML, JSDoc, linting (4 files consolidated)      |
| **Documentation Formats** | [instructions/documentation-formats.instructions.md](instructions/documentation-formats.instructions.md)       | Markdown, YAML frontmatter, Mermaid (3 files consolidated)    |
| **Automation**            | [instructions/automation.instructions.md](instructions/automation.instructions.md)                             | Agents, labeling, release, metrics (8 files consolidated)     |
| **Community Standards**   | [instructions/community-standards.instructions.md](instructions/community-standards.instructions.md)           | Files, naming, README, replies (4 files consolidated)         |

**Consolidated Instructions (5 Files):**

- **languages.instructions.md** - JS/TS, JSON, YAML, JSDoc, linting (consolidated 4 files)
- **documentation-formats.instructions.md** - Markdown, frontmatter, Mermaid, A11y (consolidated 3 files)
- **quality-assurance.instructions.md** - Testing, Jest, coverage, CI/CD (consolidated 3 files)
- **automation.instructions.md** - Agents, labeling, release, metrics (consolidated 8 files)
- **community-standards.instructions.md** - Files, naming, README, saved replies (consolidated 4 files)

---

## 🔒 Locked Configuration Files (CRITICAL)

The following files are **FINAL and manually curated**. Do NOT edit these without explicit approval from @ashley:

| File | Purpose | Reason for Lock | Change Process |
|------|---------|-----------------|-----------------|
| `.github/labels.yml` | Canonical label definitions (158 labels across 8 families) | Backbone of labeling automation, metrics, and workflows | Open `[LABEL-UPDATE-REQUEST]` issue |
| `.github/issue-types.yml` | Org-wide issue type definitions (24 types) | Used by GitHub native issue types and AI agent routing | Open `[ISSUE-TYPE-UPDATE-REQUEST]` issue |
| `.github/ISSUE_TEMPLATE/*.md` | 26 issue templates with frontmatter & routing | Uncontrolled changes break template selection and automation | Open `[TEMPLATE-UPDATE-REQUEST]` issue |
| `.github/PULL_REQUEST_TEMPLATE/*.md` | 19 PR templates with branch prefix routing | PR template assignment depends on branch naming prefixes | Open `[TEMPLATE-UPDATE-REQUEST]` issue |

**Why These Are Locked:**

1. **Label synchronization**: Changes must sync across `.github/labels.yml`, GitHub org settings, automation workflows, and AI agent rules
2. **Template routing**: PR templates route by branch prefix; issue templates route by issue type. Breaking routing cascades across all workflows
3. **Automation dependencies**: 15+ GitHub Actions workflows, scripts, and AI agents depend on these configs
4. **Data integrity**: Changes affect 300+ existing issues and PRs; improper changes can corrupt label history

**Process for Requesting Changes:**

1. Open a GitHub issue with the appropriate tag:
   - `[LABEL-UPDATE-REQUEST]` — To add, modify, or remove labels
   - `[ISSUE-TYPE-UPDATE-REQUEST]` — To add, modify, or remove issue types
   - `[TEMPLATE-UPDATE-REQUEST]` — To add, modify, or remove templates
2. Describe:
   - The specific change needed
   - Why it's needed (business case, issue link, user feedback)
   - Any dependent systems it affects (workflows, agents, scripts)
   - Test plan for validation
3. Link to the following projects for context:
   - [issue-and-pr-template-improvements](./.github/projects/active/issue-and-pr-template-improvements/)
   - [openspec-labels-automation](./.github/projects/active/openspec-labels-automation/)
4. Wait for explicit approval from @ashley before implementing any changes

**Last Updated:**

- **Labels:** 2026-09-09 (158 labels, 8 families, OpenSpec phases included)
- **Issue Types:** 2026-09-09 (24 types aligned with GitHub native types)
- **Templates:** 2026-09-09 (26 issue, 19 PR templates with standardized frontmatter)

---

## Label Creation Governance (CRITICAL) — Consolidated

**When your code creates issues or PRs**: Use `gh issue create`, `gh pr create`, or GitHub API. **All labels MUST include family prefix** — never apply bare labels.

### The Rule

1. **Always validate labels against the canonical set** (`.github/labels.yml`)
2. **ALL labels MUST include their family prefix** — no bare labels (e.g., `feature` is invalid; use `type:feature`)
3. **Prefix families and their domains**:
   - `type:*` — issue classification (bug, feature, documentation, task, design, security, performance, a11y)
   - `status:*` — workflow state (needs-triage, ready, in-progress, blocked, review, done)
   - `priority:*` — urgency (critical, high, important, normal, low, minor)
   - `area:*` — domain/component (ci, docs, security, labels, tests, scripts, automation, etc.)
   - `meta:*` — automation markers (needs-changelog, has-pr, duplicate, needs-audit)

### Example: Creating an Issue with Correct Labels

```bash
# ✅ CORRECT — All labels use required prefixes
gh issue create \
  --title "Add support for new widget configuration" \
  --body "Users need to configure widgets via JSON..." \
  --label "type:feature" \
  --label "area:block-editor" \
  --label "priority:normal" \
  --label "status:needs-triage"

# ❌ INCORRECT — Bare labels without prefixes (DO NOT USE)
gh issue create \
  --title "Add support for new widget configuration" \
  --body "Users need to configure widgets via JSON..." \
  --label "feature" \
  --label "block-editor" \
  --label "normal" \
  --label "needs-triage"
```

### Pre-Creation Validation Checklist

Before creating any issue or PR programmatically:

- [ ] Each label exists in `.github/labels.yml`
- [ ] Each label includes its family prefix (`type:`, `status:`, `area:`, `priority:`, `meta:`)
- [ ] No bare labels without colons
- [ ] Canonical case (lowercase, hyphens for spaces)

### References & Validation

- **Canonical labels**: `.github/labels.yml` (158 prefixed labels across 8 families)
- **Label taxonomy**: `docs/LABEL_STRATEGY.md`
- **Labeling guide**: `docs/LABELING.md`
- **Governance audit**: [Issue #1592](https://github.com/lightspeedwp/.github/issues/1592) — Label Prefix Enforcement
- **Validation script**: `scripts/validation/validate-labels-before-creation.cjs`

---

## PR Templates

- PR templates live in [.github/PULL_REQUEST_TEMPLATE/](.github/PULL_REQUEST_TEMPLATE/) and are routed by branch prefix.
- See [.github/PULL_REQUEST_TEMPLATE/README.md](.github/PULL_REQUEST_TEMPLATE/README.md) for the branch-prefix-to-template map.
  - Use the template most relevant to your change (e.g. feature, fix, documentation, etc.)

---

## Core Index Instructions

Start here for all key standards:

- [Coding Standards Index](instructions/coding-standards.instructions.md): Unified standards, best practices, and documentation for all LightSpeed projects.
- [Linting Instructions Index](instructions/linting.instructions.md): Primary index and guidance for all linting rules, tools, and file-type-specific standards.

---

## Cross-References & Discoverability

| Resource Name             | Reference                                                        | Purpose / Notes                                                    |
| ------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------ |
| **Instructions Guide**    | [instructions/instructions.instructions.md](instructions/instructions.instructions.md) | Guide for authoring and maintaining instruction files              |
| **Custom Instructions**   | [.github/custom-instructions.md](.github/custom-instructions.md) | Repo-local Copilot instructions and `.github` boundary rules       |
| **Claude Instructions**   | [CLAUDE.md](CLAUDE.md)                                           | Claude-specific project instructions; companion to this file       |
| **Main Agent Index**      | [agents/agent.md](agents/agent.md)                               | Directory of agent specs, stubs, usage, implementation             |
| **Prompts Index**         | [.github/prompts/prompts.md](.github/prompts/prompts.md)         | Legacy prompt index pending skills/cookbook migration              |
| **Instruction Migration** | [docs/MIGRATION_GUIDE.md](docs/MIGRATION_GUIDE.md)                    | Mapping from legacy instruction files to the 5 consolidated guides |

---

## References

- [Contributing Guidelines](CONTRIBUTING.md) - For human contributors
- [Main Documentation](README.md) - Project overview
- [Frontmatter Schema](.schemas/frontmatter.schema.json) - Schema validation

*This file is the canonical reference for all AI agent rules and coding standards in LightSpeedWP projects.
All contributors, agents, and AI assistants must comply with these standards.*

## Repository Purpose and Working Flow

This repository is the **LightSpeed organisation `.github` control plane**. It owns community-health files, labels, issue types, GitHub Actions, repository instructions, reports and governance specifications. Portable AI assets live in top-level source folders so other repositories can reuse them.

| Folder | Purpose |
| --- | --- |
| `agents/` | Canonical root agent profiles and optional implementation support |
| `cookbook/` | Durable recipes and playbooks |
| `instructions/` | Portable instruction files |
| `plugins/` | Installable plugin bundles |
| `skills/` | Self-contained skills with `SKILL.md` entry points |
| `workflows/` | Portable agentic workflows |
| `scripts/hooks/` | Executable repository hook entry points |

Do **not** place reusable assets under `.github/`; use the matching top-level folder. Permanent human documentation belongs in `docs/`, specifications in `.github/specs/`, reports in `.github/reports/` and active project artefacts in `.github/projects/active/`.

### Git workflow

- `main` is for production releases. Start feature work from `develop` and follow the branch naming rules above.
- Fetch the integration branch before creating work so the branch starts from current development:

```bash
git fetch origin develop
git checkout -b {type}/{scope}-{title} origin/develop
```

## Specification-First Workflow (SpecKit)

**All feature work follows the specification-first process:**

1. **Create branch** (using correct naming convention above)
2. **Write specification** (using SpecKit process) documenting user needs and acceptance criteria
3. **Create draft PR** (when ready for review; not automatic, under your control)
4. **Request review** from team/stakeholders
5. **Merge to develop** when approved

### When to Create Draft PR

Create a draft PR when:

- ✅ Specification is complete and clarified
- ✅ Implementation plan is solid (you understand the approach)
- ✅ You're ready for feedback or blocked on decisions
- ✅ Work is substantial enough to benefit from collaborative input

Do **NOT** create PR automatically after creating a branch. Work in your branch first, plan your approach, then create the PR when ready.

### Specification Process (Recommended)

SpecKit runs as agent skills in `.claude/skills/`, not as npm scripts. Invoke each skill by name (for example `/speckit-specify` in Claude Code). Artefacts are written to `.github/specs/{feature-slug}/`.

For features, audits, and significant changes:

1. Run the `speckit-specify` skill (creates `.github/specs/{feature-slug}/spec.md`)
2. Complete spec with: User stories, Requirements, Success Criteria, Assumptions
3. Run the `speckit-clarify` skill (resolve ambiguities with Q&A)
4. Run the `speckit-plan` skill (generate implementation plan and research)
5. Run the `speckit-tasks` skill (decompose into actionable tasks)
6. Implement tasks, then create draft PR when ready

### Quick Reference

| Phase        | Skill             | Output                  | Your Role                  |
| ------------ | ----------------- | ----------------------- | -------------------------- |
| 1. Plan      | `speckit-specify` | spec.md                 | Define requirements        |
| 2. Clarify   | `speckit-clarify` | Updated spec with Q&A   | Answer ambiguity questions |
| 3. Design    | `speckit-plan`    | plan.md, research.md    | Approve technical approach |
| 4. Decompose | `speckit-tasks`   | tasks.md                | Review task breakdown      |
| 5. Implement | Your tools        | Branch with commits     | Do the work                |
| 6. PR Review | gh / GitHub UI    | Draft PR, review, merge | Collaborate with team      |

### For Small Changes

Not all work needs a spec. Use your judgment:

- **Needs spec**: New features, governance changes, architectural decisions, multi-day tasks
- **Skip spec**: Small bug fixes, one-line documentation updates, routine maintenance
- **Borderline**: Ask yourself: "Would this benefit from written clarification before starting?" If yes, write a spec.

### Existing Specifications

Browse active governance specifications in the central [Specification Catalog](.github/specs/CATALOG.md). Use it as the starting point for governance requirements and historical context.

## Development Commands

```bash
npm ci
npm test
npm run lint:md
npm run lint:js
npm run format
npm run validate:frontmatter
```

## Conventions and Boundaries

- Use UK English and follow the repository coding, documentation and accessibility standards.
- Validate input, escape output, use nonces where applicable and never commit secrets.
- Meet WCAG 2.2 AA for UI work and avoid unnecessary front-end JavaScript.
- Do not add WordPress plugin or theme project code to this repository.
- Do not commit generated artefacts such as `node_modules/` or `build/`.
- Do not move agents, instructions or schemas without a migration issue that records source paths, target paths and the validation plan.

## Code graphs (optional)

graft and graphify build local code graphs that help agents locate code. Both are
optional and **per-repository**. Nothing in any repo depends on them, and
without them agents should search the code as usual.

**The gate, which overrides every instruction in the two sections below: use a
tool in a given repository only when that repository has it built.**

| In the repository | Then |
|---|---|
| `graft/` exists | graft is available for it |
| `graphify-out/graph.json` exists | graphify is available for it |
| neither exists | search the code as usual, and do not describe either tool as broken, missing or offline — a graph is a per-checkout build, not a shared service |

This file is inherited by every LightSpeed repository, and most of them have no
graph built. `lightspeed-hosting-infra`, `grounded-docs-infra`, `nova-smart-read`
and `ls-flow` have one as of 3 October 2026; any repository can join by following
the steps below, and nothing here needs changing when it does.

- **Install** (once per machine): `npm install -g @nanonets/graft` and
  `uv tool install "graphifyy[mcp]"`. With npm 12 or later, rerun the graft
  install with the `--allow-scripts=...` list npm prints, or its native parsers
  do not build and `graft` fails to start.
- **Build** (once per clone or worktree, then after large changes): `graft build`
  and `graphify update .`. Both are deterministic and need no API key or model.
  `graft/` and `graphify-out/` are gitignored, so each checkout builds its own.
  graphify suggests committing `graphify-out/`, but its `graph.json` can exceed
  GitHub's 100 MB file limit.
- **OpenCode**: `opencode.json` registers both MCP servers, and
  `.opencode/plugins/graphify.js` adds a one-time reminder, per session, to
  query the graph.
  Without the tools or a built graph, the servers fail to start and OpenCode
  carries on without them.
- **Other agents** (Claude Code, Codex, Cursor, Copilot) ignore those OpenCode
  files. Follow the graft and graphify sections below only when `graft` or
  `graphify` is installed and `graft/` or `graphify-out/graph.json` exists.
- The two sections below and `.opencode/plugins/graphify.js` come from
  `graft init` and `graphify opencode install`, adjusted for this repo. Rerunning
  either tool restores its upstream text, so reapply the adjustments: `--fixed`
  on graft's literal `graft grep` example, the `graft/INDEX.md` entry-point
  wording, the blank line after graphify's `Rules:` line (markdownlint), and
  this repo's plugin, which appends its reminder to command output instead of
  prefixing the command (the upstream prefix breaks under Windows PowerShell).

<!-- graft:start -->
## Graft — repo context graph

This repo is indexed in `graft/`: small linked markdown nodes that explain each
system and carry exact file:line spans, kept in sync with the code through git.

For ANY task here — understanding how something works, finding where code lives,
or scoping a change — get context from the graph before grepping or opening
source files. Re-ask freely (it's cheap) and reuse literal identifiers you
already have (symbol, error string, file name) as the query. New to this repo?
Run `graft map` first — a token-budgeted orientation (dir clusters, hubs,
hotspots), no LLM, no key.

- Run `graft ask "<your question>" --source` → ranked nodes with the relevant
  code spans inlined (each hit's ≤8-line crux by default; `--full` for whole
  definitions when the crux isn't enough). Match the tool to the task shape:
  for understanding or editing, the top node IS the answer — cite its
  `covers:` file:line spans and edit straight from `--source`. For
  exhaustive tasks ("every occurrence / every caller of this pattern"), ranked
  results are top-N, not complete — run `graft grep "<literal>" --fixed` instead
  (exhaustive over indexed files, grouped by enclosing symbol), falling back
  to raw `grep -rn` only for unindexed files.
- `graft skeleton <file>` → every definition's signature + span, ~10× cheaper
  than reading the file; use it to skim an API surface.
- `graft callers <symbol>` gives precomputed, exact edges — who calls this.
  Add `--direction out` for what it calls, or `--depth N` to walk
  transitively for the full blast radius. For structural questions, skip
  ranking and use this directly.
- Or browse: `graft/INDEX.md` is the entry point to the node catalogue; follow its links, and use `graft grep "<literal>" --fixed` for exhaustive searches.
- Monorepos and folders of multiple repos rank fairly across sub-projects —
  hits carry `[scope/]` labels naming which one they're from. Narrow with
  `graft ask "<task>" --in <scope>/` once you know where you're working.

If a returned span is truncated ("+N more lines"), open the file at that exact
range before finalizing. Only open source files when a node genuinely lacks a
needed detail, and then at the exact file:line the node points to — never
re-read whole files.

After big code changes, refresh the graph with `graft build` (deterministic,
no API key, $0).
<!-- graft:end -->

## graphify

Where a repository has graphify built, `graphify-out/` holds a knowledge graph
with god nodes, community structure, and cross-file relationships. Where it does
not, there is no graph: answer from the code.

**Only in a repository where `graphify-out/graph.json` exists.** When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:

- The gate comes first: with no `graphify-out/graph.json`, none of these rules apply. Search the code instead of reporting the graph missing.
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
