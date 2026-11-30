---
file_type: documentation
title: GitHub Labelling Strategy
description: Canonical GitHub label taxonomy, ownership and automation guidance.
version: '1.0'
author: LightSpeed Team
maintainer: LightSpeed Team
status: active
last_updated: '2026-11-30'
owners: ["lightspeedwp/maintainers"]
tags: ["labels", "labelling", "github", "automation"]
---

> **Note:** This file follows LightSpeedWP governance, frontmatter, naming, and versioning conventions as described in [VERSIONING.md](../../../../../../docs/VERSIONING.md) and [FRONTMATTER_SCHEMA.md](../../../../../../docs/FRONTMATTER_SCHEMA.md).

# LightSpeed GitHub Labelling Strategy

This document describes how LightSpeed uses GitHub labels to power automation, search, workflow routing, and community management across all repositories—including issues, pull requests (PRs), and discussions.

---

## 1. Purpose & Principles

- **Clarity & Automation:** Labels provide high-signal metadata for automation, project boards, and contributors.
- **Consistency:** All repositories follow a shared, canonical taxonomy (see `.github/labels.yml`).
- **Discoverability:** Labels make it easy to filter, search, and report on work across code, docs, and community.
- **Community Engagement:** Dedicated labels for discussions and non-code topics ensure inclusive collaboration.

---

## 2. Unified Labeling Agent & Workflow

- **Single Agent, Single Workflow:** Issue labelling, status/priority enforcement and standardisation are handled by the unified `labeling.agent.js` and `labeling-unified.yml`.
- **Router-Owned PR Types:** For configured branch types, `.github/branch-labels.yml` and `scripts/pr-template-router.js` assign one PR `type:*` for every base branch. Unknown branch types use the fallback template but receive no automatic type. On `develop` PRs the agent reconciles duplicate types; other base branches require manual reconciliation. Linear classification remains independent.
- **Labeler-Owned Defaults:** For PRs targeting `develop`, `.github/labeler.yml` manages branch-derived `priority:*` defaults and file-derived `area:*`/`lang:*` labels. It must not declare router-owned type labels because `sync-labels: true` would remove them when duplicate branch rules do not match.
- **Org-wide Config:** Label logic is controlled by `.github/labels.yml`, `.github/branch-labels.yml`, `.github/labeler.yml`, and `.github/issue-types.yml`.

---

## 3. Label Families & Categories

- **Status:** `status:*` — workflow progression (e.g. `needs-triage`, `in-progress`, `needs-review`, `blocked`)
- **Priority:** `priority:*` — urgency and scheduling (`critical`, `important`, `normal`, `minor`)
- **Type:** `type:*` — nature of work (`bug`, `feature`, `docs`, `test`, `refactor`, `performance`, `security`, etc.)
- **Area/Component:** `area:*`, `comp:*` — codebase/product area (e.g., `area:ci`, `comp:block-editor`)
- **Context:** `phase:*`, `env:*`, `device:*`, etc.
- **Meta:** `meta:*` — release hygiene, automation, triage, changelog, and workflow signals
- **Contributor:** `contrib:*` — contributor workflow (`good-first-issue`, `help-wanted`)
- **Discussion/Community:** `community`, `showcase`, `announcement`, `feedback`, `support`, `sponsorship`, `partnership`

---

## 4. Issue Labelling

### A. Automated & Manual Application

- **Templates and Forms:** Issue templates auto-assign `type:*`, `priority:*`, and initial status labels.
- **Manual Curation:** Triage and maintainers may adjust labels for clarity, routing, or as issue status changes.

### B. Minimum Required Labels per Issue

- **One** `status:*` (e.g., `status:needs-triage`, then progressing to `status:ready`, `status:in-progress`, `status:needs-review`, etc.)
- **One** `priority:*` (e.g., `priority:normal`)
- **One** `type:*` (e.g., `type:bug`, `type:feature`)
- **At least one** `area:*` or `comp:*` (e.g., `area:ci`, `comp:block-editor`)
- **Contextual/meta labels** as needed (`phase:6`, `meta:needs-changelog`, `contrib:good-first-issue`)

### C. Issue Automation

- **Issue Labels:** Issue-template frontmatter applies defaults at creation; the labelling agent resolves native issue type, content and fallback type, then applies status and fallback priority. `.github/labeler.yml` does not assign issue types.
- **Workflow Enforcement:** Issues must have required labels before work can begin or before closing.
- **Project Board Sync:** Labels map to project fields for auto-triage, status tracking, and reporting.
- **Changelog/Release:** Meta and release labels (`meta:needs-changelog`, `release:*`) trigger automation for changelog generation and versioning.

---

## 4. Pull Request (PR) Labelling

### A. Automated & Manual Application

- **Branch Prefix Mapping:** For configured branch types, branch names auto-assign `type:*` through the PR template router for every base branch; unknown types use the fallback template without an automatic type. For PRs targeting `develop`, the file labeler assigns branch-derived priority only for `hotfix/`, `security/` and `a11y/`; the labelling agent assigns `status:needs-review` and fallback priority for other prefixes.
- **File Path Matching:** PRs targeting `develop` and touching specific files/folders auto-get `area:*` or `lang:*` labels through the file labeler.
- **PR Templates:** Prompt for changelog entries, release labels, and linked issues.

### B. Minimum Required Labels per PR

- **One** `status:*` (agent default on `develop`-targeted PRs; set manually for other base branches)
- **One** `type:*` (router-assigned from configured branch prefixes for every base branch; unknown types require manual classification)
- **One** `priority:*` (branch default or agent fallback on `develop`-targeted PRs; set manually otherwise)
- **At least one** `area:*` or `comp:*` for `develop`-targeted PRs when files match a rule
- **Release:** `release:patch`, `release:minor`, or `release:major` as required
- **Meta:** `meta:needs-changelog`, `meta:triage` as needed

### C. PR Automation

- **Labeler:** For PRs targeting `develop`, `.github/labeler.yml` applies branch-derived `priority:*` defaults and file-owned `area:*`/`lang:*` labels. PR `type:*` labels remain router-owned for configured branch types on every base branch and are never declared in the syncing labeler.
- **Changelog Enforcement:** PRs missing changelog/release labels block merges; workflows auto-add `meta:needs-changelog` if absent.
- **Status Transition:** Only one `status:*` at a time (e.g., `needs-review` → `needs-qa` → `ready-for-deployment`)
- **Release Workflow:** Labels guide automated changelog compilation and semantic versioning after merge.

---

## 5. Discussion Labelling

### A. Community & Discussion-Specific Labels

- **discussion:community:** For social, networking, or open-ended topics
- **discussion:showcase:** User projects, demos, "Show & Tell" threads
- **discussion:announcement:** Official news and team updates
- **discussion:feedback:** Suggestions, general ideas, and user experience comments
- **discussion:support:** “How do I…” setup, troubleshooting, or help requests that aren’t confirmed bugs
- **discussion:sponsorship:** Funding, GitHub Sponsors, and financial topics
- **discussion:partnership:** Collaboration, business, or outreach threads

### B. How to Use

- Apply at creation or via moderator assignment.
- Encourage users to select a label when starting a new discussion.
- Use labels to filter, moderate, and prioritize community engagement.

---

## 6. Automation, Workflow, and Agents

- **Router Config:**
  `.github/branch-labels.yml` and `scripts/pr-template-router.js` own PR type defaults.
- **Labeler Config:**
  `.github/labeler.yml` owns branch-derived priority defaults and file-owned area/lang labels. It must not declare PR type defaults.
- **Workflow Enforcement:**
  - CI fails if required labels are missing or conflicting.
  - Status and priority labels drive automation in project boards and release gating.
- **Project Board Sync:**
  - Labels map to project fields for triage, status, priority, and reporting.
- **Changelog & Release:**
  - Meta and release labels trigger workflows for changelog entries and semantic version bumps.
- **Bots/Agents:**
  - Use labels to assign reviewers, escalate support, route discussions, or automate notifications.

---

## 5. How Labels Are Applied

- **Automation:**
  - For configured branch types, the router assigns PR type for every base branch; unknown types require manual classification. For `develop`-targeted PRs, file changes trigger area/lang labels and branch changes trigger priority defaults via the file labeler.
  - For `develop`-targeted PRs, the labelling agent enforces one-hot status and fallback priority; the router supplies the canonical PR type.
  - For `develop`-targeted PRs, missing or non-canonical labels are auto-corrected to match `.github/labels.yml`.
  - Changelog and release hygiene labels are nudged as needed (`meta:needs-changelog`, etc).

- **Manual adjustment:**
  - Maintainers may adjust labels as needed for clarity or triage.

---

## 6. Best Practices

- Use the most specific `area:*` or `comp:*` for filtering.
- Update labels as work progresses or scope changes.
- Review and clean up labels quarterly; remove unused or redundant entries.
- Reference [labeling.agent.md](../../../../../labeling-agent.agent.md) for agent logic details.
- See `.github/labels.yml`, `.github/labeler.yml`, and `.github/issue-types.yml` for configs.

---

## 7. Best Practices

- Keep **exactly one** `status:*` and `priority:*` label per issue/PR.
- Use the most specific `area:*`, `comp:*`, or context label for filtering.
- Update labels as work progresses or if scope changes.
- Use discussion/community labels to keep conversations organized and welcoming.
- Review and clean up labels quarterly, removing unused or redundant entries.

---

## 8. References

- [Automation Governance](https://github.com/lightspeedwp/.github/blob/develop/docs/AUTOMATION.md)
- [Issue Labels Guide](./ISSUE_LABELS.md)
- [Canonical Labels & Colours](../../../../../../.github/labels.yml)
- [Labeler rules](../../../../../../.github/labeler.yml)
- [Issue Types Guide](./ISSUE_TYPES.md)
- [Canonical Issue Types](../../../../../../.github/issue-types.yml)
- [PR Labels Guide](./PR_LABELS.md)
- [CONTRIBUTING.md](../../../../../../CONTRIBUTING.md)
- [GitHub Discussions](https://github.com/orgs/lightspeedwp/discussions)
- [Agent Spec for Labeling](../../../../../labeling-agent.agent.md)
- [labeling-unified.yml Workflow](../../../../../../.github/workflows/labeling-unified.yml)

*For questions or changes, open a PR or discussion in the `.github` repository.*

---

# LightSpeedWP Labeling Agent: Usage & Integration Guide

This document provides detailed instructions for using the unified labelling agent (`labeling.agent.js`) in your GitHub workflows. It covers configuration, modular utilities, agent orchestration, and best practices for automation across issues and PRs.

---

## 1. **Purpose**

The labelling agent automates issue labelling, status/priority enforcement, issue type assignment and label standardisation. The PR router owns PR type labels; the file labeler owns branch-priority and area/lang labels.

---

## 2. **How It Works**

- **Entry Point:**
  The agent is triggered via the `labeling-unified.yml` workflow on issue and PR events.
- **Config-Driven:**
  It uses `.github/labels.yml`, `.github/branch-labels.yml`, `.github/labeler.yml`, and `.github/issue-types.yml` for canonical label/type logic.
- **Modular Utilities:**
  The agent orchestrates shared utility modules in `scripts/agents/includes/` for label lookup, issue type assignment, file-owned rules and reporting.

---

## 3. **Utility Modules (Modularization)**

**Utilities are located in `scripts/agents/includes/` and imported as needed:**

| Utility File | Core functions | Used by |
| ------------ | -------------- | ------- |
| `label-lookup.js` | `fetchCanonicalLabels`, `buildLabelAliasMap`, `findStandardLabel` | `labeling.agent.js` |
| `labeler-utils.js` | `fetchLabelerRules`, `applyLabelerRules` | `labeling.agent.js` |
| `status-enforcer.js` | `enforceOneHotLabels`, `applyDefaultStatus`, `applyDefaultPriority` | `labeling.agent.js` |
| `label-reporting.js` | `buildLabelingReport`, `buildStandardizationReport` | `labeling.agent.js` |

---

## 4. **Agent Usage: Example Orchestration**

```javascript
// Simplified orchestration from scripts/agents/labeling.agent.js.
// routerType is the router-owned type already present on the PR, if any.
import { fetchCanonicalLabels } from "./includes/label-lookup.js";
import { fetchLabelerRules, applyLabelerRules } from "./includes/labeler-utils.js";
import {
  enforceOneHotLabels,
  applyDefaultStatus,
  applyDefaultPriority,
} from "./includes/status-enforcer.js";

async function applyManagedLabels({
  github,
  context,
  currentLabels,
  routerType,
  dryRun = false,
}) {
  const isPR = Boolean(context.payload.pull_request);
  const number = isPR
    ? context.payload.pull_request.number
    : context.payload.issue?.number;
  const owner = context.repo.owner;
  const repo = context.repo.repo;
  const hasRouterType = Boolean(routerType && currentLabels.includes(routerType));
  const orderedLabels = hasRouterType
    ? [routerType, ...currentLabels.filter((label) => label !== routerType)]
    : [...currentLabels];
  const target = { github, owner, repo, number, currentLabels: orderedLabels, dryRun };

  const canonicalLabels = fetchCanonicalLabels();
  const labelerRules = fetchLabelerRules();
  const applied = await applyLabelerRules({
    ...target,
    context,
    labelerRules,
    skipFamilies: isPR ? ["type:"] : [],
  });

  // Defaults must see labels written earlier in this run. Keep the router-owned
  // type first so generic one-hot enforcement cannot remove it.
  const mergedLabels = [...new Set([...orderedLabels, ...applied])];
  const reconciliationLabels = hasRouterType
    ? [routerType, ...mergedLabels.filter((label) => label !== routerType)]
    : mergedLabels;
  const reconciledTarget = { ...target, currentLabels: reconciliationLabels };

  await enforceOneHotLabels(reconciledTarget);
  await applyDefaultStatus({ ...reconciledTarget, isPR });
  await applyDefaultPriority(reconciledTarget);

  return { canonicalLabels, applied };
}
```

---

## 5. **Configuration & Files**

- `.github/labels.yml`: Canonical label definitions (names, colors, aliases)
- `.github/branch-labels.yml` + `scripts/pr-template-router.js`: PR type defaults
- `.github/labeler.yml`: Branch-priority and file-owned area/lang label rules
- `.github/issue-types.yml`: Canonical issue type definitions
- `scripts/agents/includes/`: Shared JS helpers for all agents/scripts

---

## 6. **Best Practices**

- **Agents orchestrate, utilities do the work:**
  Keep agent files lean—just call helpers, passing context and config.
- **Always use canonical config:**
  Never hardcode label/type lists; always read from YAML.
- **Write utility tests:**
  Each utility in `scripts/agents/includes/` should have a test in `scripts/agents/includes/__tests__/`.
- **Keep logic DRY:**
  Avoid duplicate logic for label lookup, migration, or reporting.
- **Document all new utility functions:**
  Use JSDoc or comment blocks so team members can easily extend.

---

## 7. **Troubleshooting & Extension**

- **Missing labels or types?**
  Check `.github/labels.yml` and `.github/issue-types.yml` for missing/typo entries.
- **Label not applied as expected?**
  Debug with utility tests in `scripts/agents/includes/__tests__/`.
- **Want to add a new heuristic or report?**
  Add it as a new utility in `scripts/agents/includes/`, write a test in `__tests__/`, and import it in the agent.

---

## 8. **References**

- [labels.yml](../../../../../../.github/labels.yml)
- [labeler.yml](../../../../../../.github/labeler.yml)
- [issue-types.yml](../../../../../../.github/issue-types.yml)
- [Coding Standards](../../../../../../instructions/coding-standards.instructions.md)
- [Custom Instructions](../../../../../../.github/custom-instructions.md)
- [Main Agent Spec](../../../../../labeling-agent.agent.md)
