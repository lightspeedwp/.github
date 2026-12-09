---
file_type: documentation
title: AI References Standards
description: Standards for maintaining canonical AI model and runner references
version: 1.0.1
last_updated: '2026-12-04'
---

# AI References Standards

Guidelines for maintaining authoritative documentation on AI models, their capabilities, and agent orchestration patterns.

## Overview

The `ai/` folder contains canonical reference documents for:

- AI model capabilities and constraints
- Runner configurations and patterns
- Provider-specific behaviour
- Governance and deprecation policies

These references inform agent and workflow design across the organisation.

### AI Reference Maintenance Lifecycle

```mermaid
graph LR
%%{init: { 'accessibility': { 'diagWithoutTitle':true } }}%%
    accTitle: AI reference maintenance lifecycle
    accDescr: Process flow for monitoring AI industry changes, evaluating new models, creating or updating references, and reviewing deprecations.
    A["Monitor<br/>Industry"] --> B["New Model<br/>Released?"]
    B -->|Yes| C["Evaluate<br/>Capabilities"]
    B -->|No| D["Annual<br/>Audit"]
    C --> E["Create/Update<br/>Reference"]
    E --> F["Document in<br/>ai/ folder"]
    D --> G{"Changes<br/>needed?"}
    F --> H["Update<br/>Decision Log"]
    G -->|Yes| E
    G -->|No| I["Continue<br/>Monitoring"]
    H --> J["Review<br/>Deprecations"]
```

## Quick Links

- [Folder Purpose](#folder-purpose)
- [Document Types](#document-types)
- [File Format](#file-format)
- [Model References](#model-references)
- [Runner References](#runner-references)
- [Governance](#governance)

---

## Folder Purpose

The `ai/` folder is the **canonical source** for AI-related technical decisions:

```
ai/
├── Claude.md              # Claude model capabilities
├── Gemini.md              # Gemini model capabilities
├── RUNNERS.md             # Agent runners and orchestration
├── OpenAI.md              # OpenAI models (future)
└── DECISION_LOG.md        # Decisions and rationale
```

### What Lives Here

- Model capabilities, versions, and constraints
- Provider-specific behaviours and differences
- Agent runner patterns and configurations
- Vendor governance and SLAs
- Decision rationale for tech choices

### What Does NOT Live Here

- Project-specific configurations → `CLAUDE.md` or `.github/custom-instructions.md`
- Implementation guides → `docs/` or `cookbook/`
- Agent specifications → `agents/`
- General coding standards → `docs/`

---

## Document Types

### AI Reference Type Selection

```mermaid
graph TD
%%{init: { 'accessibility': { 'diagWithoutTitle':true } }}%%
    accTitle: AI reference type selection
    accDescr: Decision tree for choosing the appropriate reference type to document, from model references to runner references to decision logs.
    A{"What should be<br/>documented?"} -->|Model capabilities<br/>& versions| B["Model Reference<br/>e.g., Claude.md"]
    A -->|Agent execution<br/>patterns| C["Runner Reference<br/>RUNNERS.md"]
    A -->|Major decisions| D["Decision Log<br/>DECISION_LOG.md"]
    B --> E["Capabilities, costs,<br/>constraints"]
    C --> F["Orchestration patterns,<br/>error handling"]
    D --> G["Design decisions,<br/>rationale, impact"]
    E --> H["✅ Store in ai/<br/>as {Model}.md"]
    F --> H
    G --> I["✅ Store in ai/<br/>as DECISION_LOG.md"]
```

### Model References

Model reference documents (e.g., `Claude.md`) document:

- **Latest Versions** — Current available models and versions
- **Capabilities** — What each model excels at (reasoning, speed, cost)
- **Constraints** — Token limits, rate limits, capabilities gaps
- **Use Cases** — When to use each model
- **Pricing** — Cost per 1M tokens (input/output)
- **Performance** — Typical latency and throughput
- **Providers** — Where to access (Claude platform, AWS Bedrock, etc.)

### Runner References

Runner references (e.g., `RUNNERS.md`) document:

- **Orchestration Patterns** — Sequential, parallel, pipeline, loop-until-dry
- **Agent Spawning** — How agents invoke other agents
- **State Management** — Preserving context across runs
- **Error Handling** — Failure modes and recovery
- **Budget Awareness** — Token budget management
- **Multi-Agent Patterns** — Adversarial verification, fan-out/fan-in

---

## File Format

### Model Reference Format

```yaml
---
name: model-name
provider: provider-name  # Claude, Gemini, OpenAI, etc.
version: 1.0.0
released: 2026-01-15
eol_date: 2027-01-15  # End of life (if applicable)
status: current  # current, deprecated, archived
last_updated: 2026-12-03
---

# Model Name

## Overview
One-paragraph summary of model focus and strengths.

## Capabilities

### Reasoning
How strong is the model's reasoning ability?

### Speed
Typical latency and throughput.

### Cost
Input/output token pricing.

### Context Window
Maximum context length supported.

## Constraints

- Limitation 1
- Limitation 2
- Limitation 3

## Use Cases

When to use this model:
- Use case 1: description
- Use case 2: description

## Comparison Table

| Aspect | This Model | Alternative |
|--------|-----------|-------------|
| Speed | Fast | Slower |
| Cost | $$ | $ |

## Recommended Settings

```javascript
const config = {
  model: 'claude-opus-5-5',
  // scope: Opus5.5+ rejects non-default sampling; API 2026-10-21 rejects sampling on every model; Opus4.6 accepts top_p on pre-2026-10-21 API; omit for Opus5.5
  maxTokens: 4096,
  
}
```

## Known Issues

- Issue 1: description and workaround
- Issue 2: description and workaround

## Related

- [RUNNERS.md](./RUNNERS.md) — How to use models in runners
- [Agent Standards](../docs/AGENT_STANDARDS.md) — Agent configuration

```

### Runner Reference Format

```yaml
---
name: multi-agent-orchestration
type: runner
version: 1.0.0
last_updated: 2026-12-03
---

# Multi-Agent Orchestration

## Overview
Patterns for spawning and coordinating multiple agents.

## Patterns

### Sequential Execution
Agents run one after another.

```javascript
const result1 = await agent('Task 1')
const result2 = await agent('Task 2', { input: result1 })
```

### Parallel Execution

Agents run concurrently.

```javascript
const results = await parallel([
  () => agent('Task A'),
  () => agent('Task B'),
  () => agent('Task C')
])
```

### Pipeline (Fan-Out)

Items flow through multiple stages.

```javascript
const processed = await pipeline(
  items,
  item => agent('Stage 1', { item }),
  item => agent('Stage 2', { item })
)
```

## Budget Management

```javascript
while (budget.total && budget.remaining() > 50_000) {
  const result = await agent('Task')
  log(`Remaining budget: ${budget.remaining()}`)
}
```

## Error Handling

```javascript
const results = await parallel(tasks)
const valid = results.filter(Boolean)  // Remove nulls
```

## Best Practices

- Keep phases between 2-5
- Use descriptive phase names
- Log progress for debugging
- Check budget before loops

```

---

## Maintenance

### Version Updates

When a new model version is released:

1. Create new document or section
2. Update `version` field
3. Mark old version as `deprecated`
4. Set `eol_date` for old versions
5. Update `last_updated`

Example:

```yaml
---
name: claude
version: 2.0.0
status: current
released: 2026-08-01
---

# Claude (v2)

[New version content]

## Previous Versions

See [Claude v1](./Claude.v1.md) for legacy information.
```

### Deprecation Policy

When deprecating a model or runner pattern:

1. **Announcement Phase** (30 days) — Mark as `deprecated`, document migration
2. **Maintenance Phase** (30 days) — Fix critical bugs only
3. **Archive Phase** (ongoing) — Move to `archive/` folder
4. **Removal Phase** (6 months+) — Remove from active docs

```yaml
---
status: deprecated
eol_date: 2026-12-31
migration: See [New Pattern](./new-pattern.md)
---

## Status: Deprecated

This model is deprecated as of 2026-09-22. Use [Claude Opus 5.5](./Claude.md) instead.
```

---

## Governance

### Decision Log

Document major decisions in `DECISION_LOG.md`:

```markdown
# AI Decision Log

## Decision: Default Model Selection

**Date:** 2026-09-22  
**Decision:** Use Claude Opus 5.5 as default for complex reasoning tasks  
**Rationale:** Best reasoning capability, acceptable latency and cost  
**Alternatives:** Claude Sonnet (faster but less capable), Claude Haiku (cheaper but limited)  
**Impact:** All new agents default to Claude Opus 5.5  
**Review Date:** 2027-01-24
```

### Review Schedule

- **Monthly:** Performance and cost metrics
- **Quarterly:** New model releases and competitive analysis
- **Annually:** Full capability audit and deprecation review

---

## Model-Specific Guidance

### Claude

Claude Opus 5.5 is the primary model. See [Claude.md](../ai/Claude.md) for:

- Model capabilities and versions
- Recommended temperature and settings
- Use cases (reasoning, code, analysis)
- Known limitations

### Gemini

Gemini offers alternative provider diversity. See [Gemini.md](../ai/Gemini.md) for:

- Model versions and capabilities
- Integration with GCP
- Comparison with Claude
- When to use Gemini

### Future Providers

Placeholders for future models:

- `OpenAI.md` — GPT models (if adopted)
- `LlamaIndex.md` — Open-source models (if supported)

---

## Examples

### Example 1: Model Reference (Claude)

```yaml
---
name: claude
provider: Anthropic
current_version: "claude-opus-5-5"
status: current
last_updated: 2026-12-03
---

# Claude Models

## Latest: Claude Opus 5.5

Anthropic recommends **Claude Opus 5.5** for most workloads and long-running agentic coding; **Claude Fable 5.2** is the highest-capability generally available model for demanding reasoning and long-horizon agentic work (`claude-fable-5-2`). **Not claiming Opus 5.5 is the single most capable model.** Source: `platform.claude.com/docs/en/models/overview`, checked 2026-12-03.

The most capable Claude model, optimised for complex reasoning and analysis.

### Capabilities

| Capability | Rating | Notes |
|------------|--------|-------|
| Reasoning | ⭐⭐⭐⭐⭐ | Best-in-class reasoning |
| Code Generation | ⭐⭐⭐⭐⭐ | Excellent code output |
| Speed | ⭐⭐⭐ | ~6s latency typical |
| Cost | $4 input / $20 output per MTok | Lower than Fable 5.2 ($8/$40); strong results |

### Use Cases

- **Recommended:** Complex analysis, code review, strategic planning
- **Not ideal:** Quick summarization (use Sonnet), cost-sensitive tasks

### Recommended Settings

```javascript
{
  model: 'claude-opus-5-5',
  // scope: Opus5.5+ rejects non-default sampling; API 2026-10-21 rejects sampling on every model; Opus4.6 accepts top_p on pre-2026-10-21 API; omit for Opus5.5
  maxTokens: 8000    // example budget only; `maxTokens` covers thinking + response on Opus 5.5; tune per workload
}
```

## Claude Sonnet 5.5

Fast, cost-effective model for standard tasks.

- **Speed:** ~2s latency
- **Cost:** $2 input / $10 output per MTok
- **Use:** Standard tasks, real-time applications

## Claude Haiku 5.5

Lightweight model for simple tasks.

- **Speed:** <1s latency
- **Cost:** Haiku 5.5 $0.10 input / $0.50 output per MTok (from $0.50 input / $2.50 output per MTok for prompts >100,000 tokens)
- **Use:** Fast responses, simple operations

```

---

## Real-World Repository Examples

### AI Reference Documents

The LightSpeedWP `.github` repository maintains canonical AI reference documents:

**File:** `ai/Claude.md`

Authoritative reference for Claude model capabilities, versions, and use cases.

Contains: Latest Claude versions, capabilities matrix, recommended settings, pricing, and use case guidance.

**File:** `ai/Gemini.md`

Reference for Google Gemini models and alternative provider patterns.

Contains: Gemini capabilities, GCP integration, comparison with Claude, when to use.

**File:** `ai/RUNNERS.md`

Orchestration patterns and runner configurations for agentic workflows.

Contains: Sequential/parallel/pipeline execution patterns, budget management, error handling, multi-agent patterns.

**File:** `ai/DECISION_LOG.md`

Log of major AI-related decisions and their rationale.

Contains: Decision records, impact analysis, alternatives considered, review dates.

See all references: [`ai/`](../../ai/)

---

## See Also

- [Agent Standards](./AGENT_STANDARDS.md) — Using models in agents
- [Workflows Standards](./WORKFLOWS_STANDARDS.md) — Multi-agent patterns
- [Skills Standards](./SKILLS_STANDARDS.md) — Model selection in skills
- [Prompts Standards](./PROMPTS_STANDARDS.md) — Prompt tuning for models

---

## Related Documentation

- [CLAUDE.md](../CLAUDE.md) — Project instructions
- [Agent Standards](./AGENT_STANDARDS.md) — Using models in agents
- [Workflows Standards](./WORKFLOWS_STANDARDS.md) — Multi-agent patterns

## External Resources

- [Claude API Documentation](https://platform.claude.com/docs/)
- [Google Gemini Documentation](https://geminicli.com/docs/)
- [OpenAI API Documentation](https://platform.openai.com/docs/)

## Rule enforcement (T019)

**Enforced** = a named validator checks it; **guidance** = documented, not machine-enforced. Verified against `scripts/validation/` + latest Claude Code/Anthropic/Agent Skills docs (checked 2026-12-04); not claiming every rule is enforced; pre-existing baseline separate.

- **frontmatter schema** `validate-frontmatter.js` (+`validate-frontmatter-changed`); `validate-links`; markdownlint. **Latest Claude/Anthropic model facts sourced + dated — guidance (no automated model-version validator; verify current official docs; always bump latest).**
- dated observation + recommendation to use latest; `claude-opus-4-8`/`claude-sonnet-5` recorded as **legacy/not-latest, not a prohibition on pre-existing files**; no automated staleness validator


---

**Last Updated:** 2026-12-04  
**Version:** 1.0.0

---

*Maintained by the 🤖 LightSpeedWP Automation Team*

_Maintained with ❤️ by the 🚀 LightSpeedWP Automation Team_
[Org Profile](https://github.com/lightspeedwp/.github/tree/main/profile)

_Maintained with ❤️ by the 🚀 LightSpeedWP Automation Team_
[Org Profile](https://github.com/lightspeedwp/.github/tree/main/profile)

_Maintained with ❤️ by the 🚀 LightSpeedWP Automation Team_
[Org Profile](https://github.com/lightspeedwp/.github/tree/main/profile)

_Maintained with ❤️ by the 🚀 LightSpeedWP Automation Team_
[Org Profile](https://github.com/lightspeedwp/.github/tree/main/profile)

_Maintained with ❤️ by the 🚀 LightSpeedWP Automation Team_
[Org Profile](https://github.com/lightspeedwp/.github/tree/main/profile)

_Maintained with ❤️ by the 🚀 LightSpeedWP Automation Team_
[Org Profile](https://github.com/lightspeedwp/.github/tree/main/profile)
