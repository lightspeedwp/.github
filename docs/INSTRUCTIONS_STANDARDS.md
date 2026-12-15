---
file_type: documentation
title: Instructions Standards
description: Portable instruction-file standards and how Claude Code loads them
version: 'v2.0'
last_updated: '2026-12-03'
author: LightSpeed Team
maintainer: LightSpeed Team
tags: ['instructions', 'standards', 'documentation', 'agents']
status: active
owners: ['LightSpeed Team']
stability: stable
domain: governance
language: 'en-GB'
---

# Instructions Standards

Guidelines for creating high-quality, reusable instruction files that guide agent behaviour and system interactions. Rule marks: **Enforced** by a named validator, or **Guidance only**. Nothing pre-existing is ignored; current repo-wide baseline is recorded as gaps, not hidden.

## Overview

Instructions are structured documents that define rules, guidelines, and procedures for AI agents and tools. Well-written instructions improve consistency, reduce errors, and make systems easier to maintain and extend. **Not every instruction file is loaded by Claude Code** (see below).

## Quick Links

- [Instruction File Purpose](#instruction-file-purpose)
- [File Format & Structure](#file-format--structure)
- [What Claude Code loads (and does not load)](#what-claude-code-loads-and-does-not-load)
- [Mandatory Sections](#mandatory-sections)
- [Frontmatter Reference](#frontmatter-reference)
- [Best Practices](#best-practices)
- [Examples](#examples)

---

## Instruction File Purpose

### What Are Instructions?

Instructions are configuration documents that:

- Define behaviour and constraints for agents
- Encode business rules and policies
- Guide decision-making in complex scenarios
- Establish communication standards
- Document governance and approval workflows

### Scope

Instructions can address:

- **Agents** — How specific agents should behave
- **Teams** — Standards for a team's work
- **Repositories** — Repository-specific rules and conventions
- **Processes** — Step-by-step procedures
- **Governance** — Approval workflows and escalation paths

### Instruction Lifecycle

```mermaid
graph LR
%%{init: { 'accessibility': { 'diagWithoutTitle':true } }}%%
    accTitle: Instruction development lifecycle
    accDescr: Process flow from drafting instructions through adding sections and examples to publishing and maintaining active instruction files.
    A["Draft<br/>instruction"] --> B["Add<br/>Frontmatter"]
    B --> C["Write<br/>Sections"]
    C --> D["Add Real<br/>Examples"]
    D --> E["Load<br/>appropriately"]
    E --> F["Review &<br/>Validate"]
    F --> G["Publish<br/>active"]
    G --> H["Maintain &<br/>Iterate"]
```

*Plain-text lifecycle:* Draft instruction -> Add frontmatter -> Write sections -> Add real examples -> Load appropriately -> Review & validate -> Publish active -> Maintain & iterate.

---

## File Format & Structure

### Filename Convention

```text
instructions/{scope}.instructions.md
```

Where `{scope}` describes the instruction's domain (kebab-case).

**Examples:**

- [coding-standards.instructions.md](../instructions/coding-standards.instructions.md)
- `instructions/pr-review-guidelines.instructions.md`
- `instructions/accessibility-wcag22.instructions.md`

### What Claude Code loads (and does not load)

This document governs LightSpeed `instructions/*.instructions.md`. **These `*.instructions.md` files are NOT automatically loaded by Claude Code.** Verified against current Claude Code docs (Claude Code 2.1.335, `code.claude.com/docs/en/memory`, checked 2026-12-03):

**Claude Code DOES load** (as _context_, not enforced configuration):

- `CLAUDE.md`, `CLAUDE.local.md`, `.claude/CLAUDE.md`
- `AGENTS.md` (root `AGENTS.md` when no `CLAUDE.md` **or `CLAUDE.local.md`**, or `@AGENTS.md` import; not `AGENTS.local.md`, `AGENTS.override.md`, or anything under `.agents/`); `CLAUDE.md` imports `AGENTS.md`
- `.claude/rules/*.md` (recursive; optional `paths` frontmatter; loaded at launch or on matching file read/write/edit)
- `@path` imports (recursive, max 4 hops; not inside backticks; external-path approval; `@~`; skipped in code spans/fences)
- Managed policy `/etc/claude-code/CLAUDE.md`, `claudeMd` managed key, `claudeMdExcludes`
- `.github/copilot-instructions.md` + `.claude/rules` migration via `/init`, `~/.claude/rules/`, `~/.claude/CLAUDE.md`. `--add-dir` + `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1` for extra dirs; `--add-dir` alone does NOT load memory; **added-dir rules with `paths` frontmatter are still excluded** (load via `.claude/rules`/`@` another way).

**Claude Code does NOT load** `*.instructions.md` **outside Claude Code rule-loading locations (`.claude/rules/`; matching `.claude/rules` files can load for subagents too)**, legacy bespoke entry files, `agents/<name>.agent.md`, `instructions/`, `docs/`, or `.claude/skills` instruction bodies automatically as memory. **`.claude/rules/*.md` is recursive, so `*.instructions.md` inside `.claude/rules/` WOULD load** (including custom-subagent path-scoped rules; `@`/rules-loading nuances apply; repo `*.instructions.md` outside `.claude/rules/` still NOT auto-loaded). LightSpeed `instructions/*.instructions.md` are read by repo tooling/agents, not Claude Code; reference via `@`, repo convention, or a `.claude/rules` pointer. **`*.agent.md` profiles are Claude Code subagents** when exposed: canonical repository `agents/<name>.agent.md`, `name`+`description`, working instructions in `AGENTS.md`; **Claude Code does NOT discover a root `agents/<name>.agent.md` alone — it needs a plugin adapter rooted at `agents/`** (or `.claude/agents/`, or plugin `agents/`); adopted GIT-2302/GIT-3041. Instructions are **not** the same as agent profiles, skills, or hooks.

### Scope Selection

```mermaid
graph TD
%%{init: { 'accessibility': { 'diagWithoutTitle':true } }}%%
    accTitle: Instruction scope selection
    accDescr: Decision tree for determining the appropriate scope of instruction files based on audience reach, from organisational to team-specific to repository-specific.
    A{"Who needs<br/>these rules?"} -->|All teams<br/>everywhere| B["organisation"]
    A -->|One team| C["team"]
    A -->|One repository| D["repository"]
    A -->|Specific<br/>workflow| E["process"]
    B --> B1["✅ instructions/coding-standards.instructions.md"]
    C --> C1["✅ instructions/qa-team-procedures.instructions.md"]
    D --> D1["✅ instructions/github-repo-conventions.instructions.md"]
    E --> E1["✅ instructions/pr-review-workflow.instructions.md"]
```

### File Format

Instructions use Markdown with YAML frontmatter. LightSpeed documentation frontmatter requires `file_type`, `title`, `last_updated` (ISO `YYYY-MM-DD`), etc.; the repo frontmatter schema validates. The instruction-specific fields below are LightSpeed conventions; **do not assert `*.instructions.md` is Claude-Code-loaded.** `type`/`file_type` distinction: repo `file_type`, not assume `type`. **Guidance only** unless a validator marks it.

```yaml
---
file_type: instructions
name: instruction-name
title: Instruction title
owners: ['LightSpeed Team']
tags: ['instructions']
stability: stable
domain: governance
description: One-line description of instruction scope
language: en-GB
scope: organisation  # or team, repository, process
version: 'v1.0'
last_updated: '2026-12-03'
audience: developers  # or agents, teams, reviewers
status: active  # active, deprecated, draft
---

# Instruction Title

## Role Declaration
[Who follows these instructions]

## Overview
[Summary of scope and purpose]

## General Rules
[Broad principles and constraints]

## Detailed Guidance
[Specific procedures and examples]

## Examples
[Real-world scenarios and solutions]

## Validation
[How to verify compliance]

## References
[Related documents and external sources]
```

---

## Mandatory Sections

Every instruction file must include these sections:

### 1. Role Declaration (H2)

Explicitly state who the instructions are for:

```markdown
## Role Declaration

These instructions are for:

- Developers contributing to this repository
- Agents reviewing pull requests
- Automated systems validating code submissions
```

### 2. Overview (H2)

Summarise the scope and purpose:

```markdown
## Overview

This document establishes coding standards for JavaScript/TypeScript
across all LightSpeedWP repositories. It covers:

- Code style and formatting
- Naming conventions
- Error handling patterns
- Documentation requirements
```

### 3. General Rules (H2)

State broad principles and constraints:

```markdown
## General Rules

1. All code must pass linting and type checking
2. No hardcoded secrets or credentials
3. Comments explain WHY, not WHAT
4. UK English throughout (organisation, optimise, colour)
```

### 4. Detailed Guidance (H2+)

Provide specific, actionable procedures with subsections:

```markdown
## Detailed Guidance

### Code Style

- Use Prettier for formatting
- Line length: 100 characters
- Semicolons: required

### Naming Conventions

- Functions: camelCase (e.g., analyseCode)
- Classes: PascalCase (e.g., CodeAnalyser)
- Constants: UPPER_SNAKE_CASE (e.g., MAX_RETRIES)

### Error Handling

- Catch specific error types
- Provide context in error messages
- Log errors appropriately
```

### 5. Examples (H2)

Include real-world scenarios demonstrating compliance.

### 6. Validation (H2)

Explain how to verify compliance:

```markdown
## Validation

Compliance is checked by:

- Linting: `npm run lint:js`
- Type checking: `npm run typecheck`
- Code review checklist
```

### 7. References (H2)

Link to related documents (use inline links, not a frontmatter `references` field):

```markdown
## References

- [Coding Standards](./coding-standards.instructions.md)
- [PR Review Guidelines](./pr-review-guidelines.instructions.md)
- [CLAUDE.md](../CLAUDE.md) — Project instructions
```

---

## Frontmatter Reference

| Field          | Type   | Required | Description                                                        |
| -------------- | ------ | -------- | ------------------------------------------------------------------ |
| `file_type`    | string | repo     | `instructions` (repository frontmatter schema validates)           |
| `name`         | string | ✅       | Unique identifier (kebab-case)                                     |
| `description`  | string | ✅       | One-line summary                                                   |
| `language`     | string | ✅       | **content language `en-GB`**                                                         |
| `scope`        | string | ✅       | `organisation`, `team`, `repository`, `process`                    |
| `version`      | string | ✅       | e.g. `v1.0` (LightSpeed convention; not a required platform field) |
| `last_updated` | string | ✅       | ISO `YYYY-MM-DD`                                                   |
| `audience`     | string | optional | Target audience (e.g. developers, agents)                          |
| `status`       | string | optional | `active`, `deprecated`, `draft`                                 |
| `title`        | string | repo     | repository frontmatter                                             |

**IMPORTANT:** Do NOT include a `references` frontmatter field. Use inline links in the References section instead.

---

## Best Practices

### Clarity and Conciseness

- Use clear, direct language; avoid jargon; explain domain-specific terms; short sentences; active voice.

### Actionability

- Provide specific, step-by-step guidance; include examples; explain WHY; document edge cases.

### Consistency

- Consistent formatting/terminology; same section structure; scannable; tables/lists/code blocks.

### Maintainability

- Update `last_updated`; track breaking changes in version; deprecation notices; link related instructions.

### Scope Clarity

- Explicit audience in Role Declaration; focused scope; no mixed domains; cross-reference.

### Claude Code honesty

- Do not claim `*.instructions.md` is loaded by Claude Code. Say what loads (`CLAUDE.md`/`AGENTS.md`/`.claude/rules`/`@`/managed) and what doesn't, and which format Claude Code does load. Reference `claude plugin validate`/`/context` only where accurate. **Guidance only.**

---

## Deprecation & Migration

### Marking as Deprecated

```markdown
## Status: Deprecated

This instruction is deprecated as of 2026-12-03. Use [New Instruction](./new-instruction.instructions.md) instead.
```

Update frontmatter `status: deprecated`.

### Migration Process

1. **Announcement phase** — deprecation notice.
2. **Maintenance phase** — fix critical issues only.
3. **Archive phase** — move to `instructions/archive/`.
4. **Removal phase** — remove after a **defined period** recorded in frontmatter/comments + policy (e.g. 6 months from archive; set explicitly per instruction; not unbounded).

---

## Integration with Agents

Canonical profile `agents/<name>.agent.md`; working instructions `AGENTS.md`; optional `.claude/rules`. **Claude Code does NOT load `*.instructions.md` as agent memory.** Reference instruction content from `AGENTS.md`/`CLAUDE.md`/`.claude/rules` via `@` or repo convention. LightSpeed `instructions:` references, where used, are repo convention, not a Claude Code-native subagent field. **Not assuming** `agents/<name>.agent.md` supports `instructions:`.

```yaml
# In agents/<name>.agent.md  (repo convention; NOT Claude-Code-native `instructions` field assumed)
instructions:
  - coding-standards
  - pr-review-guidelines
  - accessibility-wcag22
```

---

## Examples

### Real-World Repository Examples

- [coding-standards](../instructions/coding-standards.instructions.md), [a11y](../instructions/a11y.instructions.md), [documentation-formats](../instructions/documentation-formats.instructions.md), [issues](../instructions/issues.instructions.md), [pull-requests](../instructions/pull-requests.instructions.md)

### Example 1: Code Review Guidelines

```yaml
---
file_type: instructions
name: pr-review-guidelines
title: Pull Request Review Guidelines
description: Standards for reviewing pull requests
language: en-GB
scope: organisation
version: 'v1.2'
last_updated: '2026-12-03'
audience: developers, agents
status: active
---

# Pull Request Review Guidelines

## Role Declaration
These guidelines apply to human reviewers, automated code review agents, CI/CD validation systems.

## Overview
Standards for reviewing pull requests, ensuring quality, consistency, security.

## General Rules
1. All PRs require at least one approval
2. CI checks must pass before merge
3. No hardcoded secrets or credentials
4. Code must follow established standards
```

### Example 2: Accessibility Standards

```yaml
---
file_type: instructions
name: accessibility-wcag22
title: Accessibility Standards (WCAG 2.2 AA)
description: WCAG 2.2 AA accessibility standards for all projects
language: en-GB
scope: organisation
version: 'v2.0'
last_updated: '2026-12-03'
audience: developers, designers
status: active
---

# Accessibility Standards (WCAG 2.2 AA)

## Role Declaration
All developers and designers contributing to LightSpeedWP projects must follow these accessibility standards.

## Overview
WCAG 2.2 Level AA for all user-facing content.

## General Rules
1. Semantic HTML: use elements for their meaning (e.g. `<button>`/`<nav>`/`<h1>`, not styled `<div>`/`<span>`)
2. Color contrast: 4.5:1 minimum for normal text
3. Keyboard navigation: full functionality without mouse
4. Alt text on all images (descriptive alt for informative; **empty `alt=""` for decorative**);
```

---

## See Also

- [Agent Standards](./AGENT_STANDARDS.md)
- [Skills Standards](./SKILLS_STANDARDS.md)
- [Hooks Standards](./HOOKS_STANDARDS.md)
- [Documentation Formats](../instructions/documentation-formats.instructions.md)

## Related Documentation

- [CLAUDE.md](../CLAUDE.md)
- [AGENTS.md](../AGENTS.md)

## Rule enforcement (T019)

**Enforced** = a named validator checks it; **guidance** = documented, not machine-enforced. Verified against `scripts/validation/` + latest Claude Code/Anthropic/Agent Skills docs (checked 2026-12-04); not claiming every rule is enforced; pre-existing baseline separate.

- `file_type: instructions` + repo frontmatter schema — `npm run validate:frontmatter`
- `status` `active/deprecated/draft`, no `archived` — `validate-frontmatter.js`
- `language` content `en-GB`, no `references` field — repo convention; **`validate-frontmatter.js` schema + per-file-type checks, NOT every `en-GB`/`owners`/`tags`/`stability`/`domain` value; unenforced = guidance**
- links `validate-links`; markdownlint; **Claude Code NOT auto-loading `*.instructions.md` outside `.claude/rules/` — guidance (no validator)**


---

**Last Updated:** 2026-12-03
**Version:** v2.0
