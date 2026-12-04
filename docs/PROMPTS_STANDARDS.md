---
file_type: documentation
title: Prompts Standards
description: Standards for creating reusable prompt templates and patterns, and how Claude Code loads (or does not load) them
version: 'v2.0'
last_updated: '2026-12-03'
author: LightSpeed Team
maintainer: LightSpeed Team
tags: ['prompts', 'standards', 'documentation', 'agents']
status: active
owners: ['LightSpeed Team']
stability: stable
domain: governance
language: 'en-GB'
---

# Prompts Standards

Guidelines for creating reusable, well-tested prompt templates that agents and tools can leverage. Rules below are documented; **not** claiming per-rule **Enforced**/**Guidance only** marks here (enforcement is tracked for T019). Nothing pre-existing is ignored.

## Overview

Prompts are structured templates that guide AI models towards consistent, high-quality outputs. Reusable prompts reduce duplication, improve consistency, and enable easier testing and refinement. **Not every `prompts/` file is loaded by Claude Code** (see below).

### Prompt Development Lifecycle

```mermaid
graph LR
%%{init: { 'accessibility': { 'diagWithoutTitle':true } }}%%
    accTitle: Prompt development lifecycle
    accDescr: Step-by-step progression from defining a use case through drafting, testing, tuning, validation, and publishing reusable prompts.
    A["Define<br/>Use Case"] --> B["Draft<br/>Prompt"]
    B --> C["Test with<br/>Model"]
    C --> D["Tune<br/>Parameters"]
    D --> E["Create Test<br/>Cases"]
    E --> F["Document<br/>Variables"]
    F --> G["Validate<br/>Output"]
    G --> H["Publish"]
    H --> I["Monitor<br/>Performance"]
    I --> J["Update &<br/>Maintain"]
```

*Plain-text lifecycle:* Define use case -> Draft prompt -> Test with model -> Tune parameters -> Create test cases -> Document variables -> Validate output -> Publish -> Monitor performance -> Update & maintain.

---

## Prompt Concept

### What Is a Reusable Prompt?

A reusable prompt is a template that:

- Solves a specific, well-defined task
- Uses placeholder variables for dynamic content
- Has clear input/output specifications
- Is tested and documented
- Can be versioned independently
- Is shared across multiple agents or tools

### Prompts vs. One-Off Instructions

| Aspect         | Reusable Prompt               | One-Off Instruction |
| -------------- | ----------------------------- | ------------------- |
| **Scope**      | Specific task                 | Single use          |
| **Variables**  | Placeholders (`{{variable}}`) | Hard-coded values   |
| **Testing**    | Comprehensive test suite      | Manual validation   |
| **Versioning** | Semantic versioning           | Not versioned       |
| **Sharing**    | Multiple agents               | Single context      |

### Prompt Type Selection

```mermaid
graph TD
%%{init: { 'accessibility': { 'diagWithoutTitle':true } }}%%
    accTitle: Prompt type selection based on goal
    accDescr: Decision tree for selecting prompt type based on primary goal, output format needs, and desired structure from accuracy to creativity.
    A{"What's the<br/>primary goal?"} -->|Accuracy &<br/>Consistency| B{"Need exact<br/>output format?"}
    A -->|Creativity &<br/>Variation| C["Use High Temperature<br/>0.8-1.0"]
    B -->|Yes| D["Deterministic Prompt<br/>Temperature: 0-0.3"]
    B -->|No| E{"Need structured<br/>output?"}
    E -->|Yes| F["Structured Prompt<br/>with JSON schema"]
    E -->|No| G["Creative Prompt<br/>Temperature: 0.5-0.7"]
    C --> H["✅ Set up Testing<br/>for Variety"]
    D --> H
    F --> H
    G --> H
```

---

## File Format

Reusable prompts are stored in the `prompts/` folder as Markdown files with YAML frontmatter.

### Filename Convention

```text
prompts/{prompt-name}.md
```

**Examples:**

```text
prompts/code-review-checklist.md
prompts/security-audit-template.md
prompts/documentation-generator.md
```

### What Claude Code loads (and does not load)

This document governs `prompts/{name}.md`. **`prompts/*.md` here is NOT automatically loaded by Claude Code.** Verified against current Claude Code docs (Claude Code 2.1.335, `code.claude.com/docs/en/memory`, `/skills`, `/plugins-reference`, checked 2026-12-03):

**Claude Code DOES load** custom commands/skills + memory:

- **Custom commands**: `.claude/commands/*.md` (and `.claude/commands/**`), invoked `/name`, `/plugin:name`, **nested `/dir:name`** (e.g. `.claude/commands/frontend/component.md`→`/frontend:component`), optional `description`, `argument-hint`, `allowed-tools`, `model`, etc.; `commands` in plugins (flat `.md`, dirs, object map); `.claude-plugin/marketplace.json` `commands`.
- **Skills**: `.claude/skills/*/SKILL.md`, `SKILL.md` per Agent Skills spec; plugin `skills/`; `$ARGUMENTS` etc.
- **Subagents**: canonical repo `agents/<name>.agent.md` is a **repository convention, NOT loaded directly by Claude Code**; needs a **plugin adapter rooted at `agents/`** **or** files in `.claude/agents/`, **or** plugin `agents/`; separate.
- **Memory**: `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, `.claude/rules`, `@path`. **If `CLAUDE.md` and `AGENTS.md` are both present in/above the working directory, Claude Code reads only `CLAUDE.md` by default; `AGENTS.md` references then may not load.** Load both via `@AGENTS.md` in `CLAUDE.md` **or** `Project instructions=claude-md-and-agents-md`. **A mere prose mention of `AGENTS.md` in `CLAUDE.md` is NOT an import;** the `@AGENTS.md` import (or `claude-md-and-agents-md`) is required to load both. the setting comes from **user `~/.claude/settings.json`, `--settings`, or managed settings only — NOT committable for the team.**
- `@path` references inside loaded files; `@`-reference a repo `prompts/` file to pull it in manually.

**`{{var}}` vs Claude Code:** LightSpeed `{{variable}}` is repo-convention; **Claude Code custom commands do NOT substitute `{{language}}`/`{{code}}`; convert `{{X}}`→`$ARGUMENTS`,`$ARGUMENTS[N]`,`$N`,`$name` (named `arguments`); **`${CLAUDE_*}` are specific session/path vars, NOT arbitrary args; no `${CLAUDE_LANGUAGE}`**. `$name` named args require `arguments` frontmatter declaration** (e.g. `arguments: [language, code, output_format]`, then `$language`, `$code`, `$output_format`); **`$ARGUMENTS` is the whole argument string; quote multi-word values** (e.g. `/review TypeScript "const x = 1" markdown`); **for multiple distinct placeholders use `$0`/`$1`/`$2` (0-based, unquoted splits) or named args; reserve `$ARGUMENTS` for one combined input.** when making a `.claude/commands` file; retain `{{}}` only for repo tooling.

**Claude Code does NOT load** `prompts/`, `prompts/*.md`, `*.prompt.md`, or a separate legacy entry file automatically. LightSpeed `prompts/*.md` is for repo tooling; **use `.claude/commands/` for Claude-Code-loaded prompts.** **Not assuming** `agents/<name>.agent.md` supports a native `prompts:` profile field; `prompts:` references are repo convention. `model`/`temperature` in a LightSpeed prompt file are documentation unless a runtime reads them; Claude Code custom-command `model` is separate.

### File Structure

```yaml
---
file_type: prompt
title: Prompt title
name: prompt-name
description: One-line description of what this prompt does
version: '1.0.0'
use_case: code-review
model: claude-opus-5-5
context_tokens: 8000
success_criteria:
  - criterion_1
  - criterion_2
testing: true
last_updated: '2026-12-03'
---

# Prompt Name

## Purpose
What this prompt is designed to accomplish and why it exists.

## Input Format
### Expected Structure
- Input 1: description
- Input 2: description

### Example
Input data example

## Output Format
### Expected Structure
- Output field 1: description
- Output field 2: description

### Example
Output example

## Prompt Template
[Prompt text with placeholders]

## Variables
- `{{variable_1}}` — Description
- `{{variable_2}}` — Description

## Usage Example
### Input
Specific input
### Output
Expected output

## Testing
How to validate this prompt works correctly.

## Tuning Parameters
- **Temperature**: (consistency/creativity)
- **Max tokens**: (output length limit)
- **Top P**: (diversity control)

## Performance Notes
Expected performance, token usage, cost.

## Related Prompts
Links to similar or dependent prompts.
```

> Note: the LightSpeed `prompts/` frontmatter above is a repo convention; **not** claiming `prompts/*.md` is loaded by Claude Code, nor that `file_type`/`use_case`/`temperature` are Claude-Code-native fields. `.claude/commands` files have their own (different) schema.

---

## Template Structure

### Prompt Template Section

The actual prompt text goes in a fenced code block:

```markdown
## Prompt Template

You are a code reviewer specializing in {{expertise_area}}.

Review the following code for:

1. {{review_criterion_1}}
2. {{review_criterion_2}}

Code:
{{code}}

Provide feedback in {{format}}.
```

### Variables Section

Document every placeholder:

```markdown
## Variables

- `{{expertise_area}}` — Domain expertise (e.g., "security", "performance", "accessibility")
- `{{review_criterion_1}}` — First criterion to check
- `{{review_criterion_2}}` — Second criterion to check
- `{{code}}` — The code to review (full content)
- `{{format}}` — Output format (e.g., "structured JSON" or "markdown list")
```

### Usage Example

Provide a realistic example with input + output.

---

## Best Practices

### Prompt Engineering

- **Clear role**; **specific task**; **explicit output format**; **examples**; **constraints**; UK English.

### Naming & Documentation

- Descriptive names `code-review-checklist` not `review`; document purpose; explain all variables; realistic examples; note performance.

### Variables

- Double-brace `{{variable_name}}`; snake_case; document purpose + expected values + examples; validate all placeholders documented.

### Testing

- Test cases with varied inputs; document expected outputs; edge cases; validate output format; measure token usage.

### Versioning

Follow semantic versioning: **MAJOR** output-format change; **MINOR** new optional variables; **PATCH** clarity/typo. **Full SemVer `major.minor.patch`.** (LightSpeed convention; not a Claude-Code-native requirement.)

---

## Testing Prompts

### Creating Test Cases

```javascript
{
  name: "test-name",
  input: { variable_1: "value", variable_2: "value" },
  expectedOutput: { field_1: "pattern", field_2: "pattern" },
  successCriteria: ["Output contains field_1", "Output is valid JSON"]
}
```

### Validation Checklist

- [ ] Prompt produces valid output format
- [ ] All variables properly substituted
- [ ] Output matches success criteria
- [ ] Token usage within expectations
- [ ] Edge cases handled
- [ ] Output consistent across runs

---

## Performance Tuning

> **Models:** (and `temperature` only where model accepts sampling; Sonnet 5.5 rejects it)  use latest Claude; **always bump to latest Opus/Sonnet when available.** Current (official Anthropic, `platform.claude.com/docs/en/models/overview`, checked 2026-12-03): **Claude Opus 5.5** `claude-opus-5-5`, **Claude Sonnet 5.5** `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`. `claude-opus-4-8`/`claude-sonnet-5` are **legacy** (not latest; user reports deprecated; verify current on official docs; **don't pin**). `model`/`temperature` here are repo-convention unless a runtime reads them; **non-default sampling/temperature can be rejected on later/adaptive-thinking models** (don't assume `temperature:0.3`+model works); Claude Code custom-command `model` separate.


### Model Selection

| Model            | Use Case                         |
| ---------------- | -------------------------------- |
| Claude Opus 5.5  | Complex reasoning, high accuracy |
| Claude Sonnet 5.5  | Balanced speed/quality           |
| Claude Haiku 5.5 | Fast, simple tasks               |

> Verify current model names/versions against provider docs; not assumed.

### Temperature

- **0.0–0.3**: Deterministic, factual (code review, analysis)
- **0.5–0.7**: Balanced (generation with guidelines)
- **0.8–1.0**: Creative, varied (brainstorming, ideation)

**Exception:** **Claude Sonnet 5.5 (and adaptive-thinking/later models) reject `temperature`, `top_p`, `top_k` (HTTP 400); omit sampling**; ranges apply only where target model accepts sampling. **API version `2026-10-21` rejects `temperature`/`top_p`/`top_k` on every model EVEN WHEN DEFAULT-VALUED; OMIT THE PARAMETERS ENTIRELY.** On older API versions some models allow non-default `top_p` (e.g. `0.95`–`1`) with thinking; the newer-model restriction is non-default sampling on older versions. Check target model **and** API version together.

### Max Tokens

Set appropriate limits (e.g., code review 2000–4000, summary 500–1000, analysis 4000–8000).

---

## Integration with Agents

Canonical profile `agents/<name>.agent.md`; working instructions `AGENTS.md`. **Claude Code does NOT load repo `prompts/` as agent memory.** Reference a prompt from `AGENTS.md`/`.claude/commands`/`@`, or implement a custom command/skill. LightSpeed `prompts:` references are repo convention; **not assuming** `agents/<name>.agent.md` has a native `prompts` field.

```yaml
# In agents/<name>.agent.md  (repo convention; NOT Claude-Code-native `prompts` field assumed)
prompts:
  - code-review-checklist
  - security-audit-template
  - documentation-generator
```

---

## Examples

### Example 1: Code Review Prompt

```yaml
---
file_type: prompt
title: Code Review — Security Focus
name: code-review-security-focus
description: Review code for security vulnerabilities and best practices
version: '1.0.0'
use_case: code-review
model: claude-opus-5-5
context_tokens: 12000
testing: true
---

# Code Review — Security Focus

## Prompt Template
You are an expert security code reviewer.
Review the following {{language}} code for security vulnerabilities (CWE/OWASP), secure coding violations, authz, input validation, cryptographic weaknesses.
Code:
{{code}}
Provide findings as {{output_format}}.

## Variables
- `{{language}}` — Programming language (JavaScript, Python, Go, ...); example: `TypeScript`
- `{{code}}` — Complete source code to review/document; example: `const x = 1`
- `{{output_format}}` — Output format; example: `structured JSON` or `markdown`
```

### Example 2: Documentation Generator Prompt

```yaml
---
file_type: prompt
title: API Documentation Generator
name: documentation-generator-api
description: Generate API documentation from code
version: '1.1.0'
use_case: documentation
model: claude-sonnet-5-5
testing: true
---

# API Documentation Generator

## Prompt Template
Generate {{format}} API documentation for this {{language}} code: description, params, returns, usage, errors.
Code:
{{code}}
API style: {{style}}

## Variables
- `{{format}}` — Doc format; example: `markdown` or `JSDoc`
- `{{language}}` — Language; example: `TypeScript`
- `{{code}}` — Source code; example: `function add(a,b){return a+b}`
- `{{style}}` — Doc style; example: `JSDoc`, `OpenAPI`
```

---

## Real-World Repository Examples

Repository reference prompts in `prompts/` (repo tooling; not Claude-Code-auto-loaded). See [`prompts/README.md`](../prompts/README.md). Reference via `@`, `.claude/commands`, or agent convention.

---

## See Also

- [Agent Standards](./AGENT_STANDARDS.md)
- [Skills Standards](./SKILLS_STANDARDS.md)
- [Workflows Standards](./WORKFLOWS_STANDARDS.md)
- [AI References Standards](./AI_REFERENCES_STANDARDS.md)

## Related Documentation

- [Prompt Engineering Guide](https://www.anthropic.com/engineering/building-effective-agents)
- [Claude Documentation](https://platform.claude.com/docs/)
- [Claude Code custom commands](https://code.claude.com/docs/en/skills) and [memory](https://code.claude.com/docs/en/memory)

## Rule enforcement (T019)

**Enforced** = a named validator checks it; **guidance** = documented, not machine-enforced. Verified against `scripts/validation/` + latest Claude Code/Anthropic/Agent Skills docs (checked 2026-12-04); not claiming every rule is enforced; pre-existing baseline separate.

- `file_type: prompt` + repo frontmatter schema — `npm run validate:frontmatter`
- `language`,`title`,`owners`,`tags`,`status`,`stability`,`domain`, no `references` — `validate-frontmatter.js`
- markdownlint/prettier; **Claude Code `.claude/commands`/skills `$0`/named-args/sampling-API accuracy — guidance (no validator; `claude plugin validate` for commands)**


---

**Last Updated:** 2026-12-03
**Version:** v2.0
