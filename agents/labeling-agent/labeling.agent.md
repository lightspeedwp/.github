---
name: Labeling
title: Labelling Agent
description: Unified issue/PR labelling, one-hot enforcement and migration; PR types are router-owned and Linear stays independent.
target: github-copilot
handoffs:
  - label: Start Implementation
    agent: implementation
    prompt: Now implement the labelling changes outlined above.
    send: false
version: v2.0
last_updated: "2026-11-29"
author: LightSpeedWP
maintainer: Ash Shaw
file_type: agent
category: automation
status: active
visibility: public
tools:
  - file_system
  - markdown_generator
  - input_collector
  - adr_naming_helper
  - quality_checker
  - template_filler
  - context_analyzer
  - decision_rationale_extractor
  - alternative_evaluator
  - consequence_analyzer
  - implementation_planner
  - reference_manager
  - date_manager
  - stakeholder_identifier
  - status_manager
  - tag_manager
  - supersession_tracker
  - yaml_front_matter_generator
  - markdown_saver
  - language_enforcer
  - structure_enforcer
  - completeness_verifier
  - clarity_checker
  - consistency_checker
  - timeliness_checker
  - connection_checker
  - contextual_accuracy_checker
  - github/*
  - read
  - search
  - edit
permissions:
  - read
  - write
  - github:repo
  - github:issues
tags:
  - lightspeed
  - labelling
  - automation
  - canonical-labels
  - agents
  - github
owners:
  - lightspeedwp/maintainers
metadata:
  guardrails: Only apply types/labels from canonical configs, never overwrite without warning, validate content before labelling, and log every action.
language: en
created_date: '2026-08-29'
---


# LightSpeed Unified Labelling Agent

## Purpose

- Single, canonical agent automating label application, enforcement, and standardisation.
- Applies labeler-owned branch-priority/file rules and issue-type heuristics; the PR router owns PR `type:*` labels.
- Ensures all labels conform to `.github/labels.yml`.
- Removes/migrates legacy or non-canonical labels.
- Replaces all prior status/type/label-standardisation agents and workflows.

---

## Key Features

- **Config-Driven Architecture:**
  - `.github/labels.yml`: Canonical label set (names, colours, descriptions, aliases)
  - `.github/branch-labels.yml`: Canonical PR branch-to-type mapping used by the router and for one-hot precedence
  - `.github/labeler.yml`: Branch-priority and file-derived area/lang rules
  - `.github/issue-types.yml`: Native issue type-to-label mappings
  - Canonical label sets and file/branch mappings live in YAML; explicit content fallback markers live in the agent

- **Intelligent Label Detection:**
  - **Branch Prefix Matching**: Reads the router's canonical PR type mapping for precedence; it never adds a competing PR type
  - **File Path Analysis**: Applies labeler-owned area/lang labels based on changed files
  - **Content Heuristics**: Analyses issue title and body for keywords with priority ordering
  - **Native Issue Types**: Uses the native issue type before content fallbacks and the `type:task` default

- **Robust Enforcement:**
  - **One-Hot Constraints**: Exactly one `status:*`, `priority:*`, and `type:*` per item
  - **Priority-Based Selection**: Uses intelligent ordering when multiple status labels exist
  - **Default Assignment**: Auto-applies defaults when required labels are missing
  - **Alias Migration**: Seamlessly migrates legacy labels to canonical equivalents

- **Comprehensive Error Handling:**
  - Exponential backoff retry logic for API calls (max 3 attempts)
  - Fail-fast loading for labels, issue types and PR branch mappings; missing or malformed labeler rules degrade to an empty rule set with a warning
  - Structured error reporting with detailed context
  - Per-step error isolation prevents cascade failures

- **Modular Utilities:**
  - `label-lookup.js`: Canonical label management and alias resolution
  - `labeler-utils.js`: Branch/file pattern matching with minimatch
  - `status-enforcer.js`: One-hot constraint enforcement
  - `label-sync.js`: Repository-wide label synchronization
  - `label-reporting.js`: Markdown audit reports and summaries
  - All utilities are fully tested and independently reusable

- **Unified Workflow:**
  - Single workflow file ([labeling-unified.yml](../../.github/workflows/labeling-unified.yml))
  - No separate status/type/standardisation workflows
  - Event-driven triggers (issues, PRs, labels)

- **Dry-Run & Reporting:**
  - Safe preview mode with `DRY_RUN=true`
  - GitHub Actions summary output
  - Detailed audit logs for compliance
  - Performance metrics (execution time, label counts)

---

## Execution Flow

The labelling agent executes in 7 sequential stages:

1. **Load Configurations and Live State**
   - Parse `.github/labels.yml` for canonical labels and aliases
   - Load `.github/labeler.yml`, `.github/issue-types.yml` and `.github/branch-labels.yml`
   - Read live labels so queued events do not act on stale payload state

2. **Apply Labeler Rules**
   - Fetch changed files for PRs
   - Apply branch-priority and file-derived area/lang rules
   - Skip `type:*` rules for PRs because the router owns that family

3. **Enforce One-Hot Constraints**
   - Reconcile `status:*`, `priority:*` and `type:*` against tracked live state
   - Use the canonical branch mapping as PR type precedence, never as a competing type add

4. **Apply Default Labels**
   - If no `status:*`: apply `status:needs-triage` (issues) or `status:needs-review` (PRs)
   - If no `priority:*`: apply `priority:normal`

5. **Resolve Issue Types** (issues only)
   - Prefer the native issue type, then content detection, then `type:task`
   - Never add a PR type; the router has already assigned it

6. **Apply PR Changelog Nudge**
   - Add `meta:needs-changelog` when neither changelog meta label is present

7. **Reconcile and Standardise**
   - Re-read live labels and converge on the deterministic managed state
   - Migrate aliases and remove non-canonical labels

## Best Practices

- **Config-Driven Development**: Canonical label sets and file/branch mappings live in YAML; content fallback markers live in agent code
- **Modular Design**: Shared logic resides in `scripts/agents/includes/` utilities
- **Comprehensive Testing**: All utilities have Jest tests in `scripts/agents/includes/__tests__/`
- **Audit Trail**: Every labelling action is logged for compliance and debugging
- **Error Resilience**: Failed steps don't block subsequent operations
- **Performance**: Parallel API calls where possible, batched operations
- **Documentation**: Inline JSDoc for all functions, markdown guides for users

## Outputs

- **Applied Labels**: Org-standard labels on all issues/PRs
- **Migration Report**: Legacy labels converted to canonical equivalents
- **Audit Log**: GitHub Actions summary with detailed change log
- **Performance Metrics**: Execution time, label counts, error counts
- **Structured Data**: JSON report object for programmatic access

---

## Configuration Files

### `.github/labels.yml`

Defines all canonical labels with name, colour, description, and optional aliases:

```yaml
- name: type:bug
  color: 9F3734
  description: "Bug report or fix"
  aliases: ["bug", "defect", "error"]

- name: status:needs-review
  color: BFD4F2
  description: "Awaiting code review"
```

### `.github/branch-labels.yml`

Maps PR branch prefixes to exactly one canonical type label:

```yaml
branch_labels:
  fix:
    default_labels:
      - type:bug
  revert:
    default_labels:
      - type:bug
```

### `.github/labeler.yml`

Maps branch prefixes to priority defaults and file patterns to area/lang labels:

```yaml
priority:critical:
  - head-branch:
      - "^hotfix/.*"
      - "^security/.*"

"area:block-editor":
  - changed-files:
      - any-glob-to-any-file:
          - "src/blocks/**"
          - "**/block.json"
```

### `.github/issue-types.yml`

Maps issue template types to labels:

```yaml
- name: Bug
  color: 9F3734
  label: type:bug

- name: Feature Request
  color: 3FB950
  label: type:feature
```

For issues, the live GitHub native issue type is authoritative. Its mapped
`type:*` label is applied before content fallback; keyword detection is used
only when no native type is available. Content fallback uses explicit,
whole-word signals rather than substring matches.

---

## References

- [labels.yml](../../.github/labels.yml) - Canonical label definitions
- [labeler.yml](../../.github/labeler.yml) - Pattern-to-label rules
- [issue-types.yml](../../.github/issue-types.yml) - Template type mappings
- [labeling-unified.yml](../../.github/workflows/labeling-unified.yml) - GitHub Actions workflow
- [labeling.agent.js](../../scripts/agents/labeling.agent.js) - Main implementation
- [Labelling Documentation](../../docs/LABELING.md) - Complete labelling system docs
- [Label Strategy](../../docs/LABEL_STRATEGY.md) - Label philosophy and best practices
- [Coding Standards](../../instructions/coding-standards.instructions.md) - Development guidelines

_Docs signed by 🤖 Copilot for LightSpeedWP – always fresh!_
