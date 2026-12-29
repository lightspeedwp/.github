---
file_type: documentation
title: Labelling Agent Usage and Integration
description: Operational guide for the unified labelling agent, helper modules and orchestration.
version: '1.0'
author: LightSpeed Team
maintainer: LightSpeed Team
status: active
last_updated: '2026-11-30'
owners: ["lightspeedwp/maintainers"]
tags: ["labelling", "labels", "automation", "github"]
---

# LightSpeedWP Labeling Agent: Usage & Integration Guide

<!-- BADGES-START -->
![Checks](https://img.shields.io/badge/Checks-OK-success.svg)
![Docs Validation](https://img.shields.io/badge/Docs%20Validation-OK-success.svg)
![GitLeaks](https://img.shields.io/badge/GitLeaks-OK-success.svg)
![Labeling Governance](https://img.shields.io/badge/Labeling%20Governance-OK-success.svg)
![Main Branch Guard](https://img.shields.io/badge/Main%20Branch%20Guard-OK-success.svg)
![Metadata Governance](https://img.shields.io/badge/Metadata%20Governance-OK-success.svg)
![Release](https://img.shields.io/badge/Release-OK-success.svg)
![Template Enforcement](https://img.shields.io/badge/Template%20Enforcement-OK-success.svg)
![Validate PR Template](https://img.shields.io/badge/Validate%20PR%20Template-OK-success.svg)
![Badges: Documentation Update](https://img.shields.io/badge/Badges:%20Documentation%20Update-OK-success.svg)
![Badges: Health Check](https://img.shields.io/badge/Badges:%20Health%20Check-OK-success.svg)
![Badges: README Status Maintenance](https://img.shields.io/badge/Badges:%20README%20Status%20Maintenance-OK-success.svg)
![Badges: Workflow Inventory Audit](https://img.shields.io/badge/Badges:%20Workflow%20Inventory%20Audit-OK-success.svg)
[![branch-name-validation](https://github.com/lightspeedwp/.github/actions/workflows/branch-name-validation.yml/badge.svg?branch=develop)](https://github.com/lightspeedwp/.github/actions/workflows/branch-name-validation.yml)
[![branch-validation-metrics-aggregator](https://github.com/lightspeedwp/.github/actions/workflows/branch-validation-metrics-aggregator.yml/badge.svg?branch=develop)](https://github.com/lightspeedwp/.github/actions/workflows/branch-validation-metrics-aggregator.yml)
[![changelog-management](https://github.com/lightspeedwp/.github/actions/workflows/changelog-management.yml/badge.svg?branch=develop)](https://github.com/lightspeedwp/.github/actions/workflows/changelog-management.yml)
[![changelog-validation](https://github.com/lightspeedwp/.github/actions/workflows/changelog-validation.yml/badge.svg?branch=develop)](https://github.com/lightspeedwp/.github/actions/workflows/changelog-validation.yml)
[![documentation](https://github.com/lightspeedwp/.github/actions/workflows/documentation.yml/badge.svg?branch=develop)](https://github.com/lightspeedwp/.github/actions/workflows/documentation.yml)
[![labeling-unified](https://github.com/lightspeedwp/.github/actions/workflows/labeling-unified.yml/badge.svg?branch=develop)](https://github.com/lightspeedwp/.github/actions/workflows/labeling-unified.yml)
[![pr-template-routing](https://github.com/lightspeedwp/.github/actions/workflows/pr-template-routing.yml/badge.svg?branch=develop)](https://github.com/lightspeedwp/.github/actions/workflows/pr-template-routing.yml)
[![validate-specifications](https://github.com/lightspeedwp/.github/actions/workflows/validate-specifications.yml/badge.svg?branch=develop)](https://github.com/lightspeedwp/.github/actions/workflows/validate-specifications.yml)
[![workflow-lint](https://github.com/lightspeedwp/.github/actions/workflows/workflow-lint.yml/badge.svg?branch=develop)](https://github.com/lightspeedwp/.github/actions/workflows/workflow-lint.yml)
<!-- BADGES-END -->

This document provides detailed instructions for using the unified labelling agent (`labeling.agent.js`) in your GitHub workflows. It covers configuration, modular utilities, agent orchestration, and best practices for automation across issues and PRs.

---

## 1. **Purpose**

The labelling agent automates issue labelling, status/priority enforcement, issue type assignment and label standardisation. The PR router owns PR type labels; the file labeler owns branch-priority and area/lang labels.

---

## 2. How It Works

- **Entry Point:**
  The agent is triggered via the `labeling-unified.yml` workflow on issue and PR events.
- **Config-Driven:**
  It uses `.github/labels.yml`, `.github/branch-labels.yml`, `.github/labeler.yml`, and `.github/issue-types.yml` for canonical label/type logic.
- **Modular Utilities:**
  The agent orchestrates shared utility modules in `scripts/agents/includes/` for label lookup, issue type assignment, file-owned rules and reporting.

---

## 3. Utility Modules (Modularization)

**Utilities are located in `scripts/agents/includes/` and imported as needed:**

| Utility File | Core functions | Used by |
| ------------ | -------------- | ------- |
| `label-lookup.js` | `fetchCanonicalLabels`, `buildLabelAliasMap`, `findStandardLabel` | `labeling.agent.js` |
| `labeler-utils.js` | `fetchLabelerRules`, `applyLabelerRules` | `labeling.agent.js` |
| `status-enforcer.js` | `enforceOneHotLabels`, `applyDefaultStatus`, `applyDefaultPriority` | `labeling.agent.js` |
| `label-reporting.js` | `buildLabelingReport`, `buildStandardizationReport` | `labeling.agent.js` |

---

## 4. Agent Usage: Example Orchestration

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

## 7. Troubleshooting & Extension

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

---

*Maintained by the 🤖 LightSpeedWP Automation Team*
