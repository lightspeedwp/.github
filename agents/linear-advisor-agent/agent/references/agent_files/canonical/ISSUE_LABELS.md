---
file_type: documentation
title: Issue Labelling Guide
description: Canonical issue label families, defaults and labelling automation guidance.
version: '1.0'
author: LightSpeed Team
maintainer: LightSpeed Team
status: active
last_updated: '2026-11-30'
owners: ["lightspeedwp/maintainers"]
tags: ["labelling", "labels", "issues", "automation"]
---

# .github/ISSUE_LABELS.md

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

> **Note:** Issue-template defaults and the unified labelling agent handle issue labels, status and issue types. PR types are router-owned; branch-priority and file-derived labels are labeler-owned. Canonical definitions remain in ../../../../../../.github/labels.yml, ../../../../../../.github/branch-labels.yml and ../../../../../../.github/labeler.yml. Linear classification is independent.

---

## Purpose

Defines the org-wide standard for providing high‑signal, automated **Issue labelling** for review routing, release hygiene, and search in LightSpeed projects.
Use this reference to classify Issues consistently, apply correct labels, and align with org-wide automation and reporting.

---

## Label Families (Issues)

- **`status:*`** — blocked, duplicate, in-progress, needs-\*, on-hold, ready, wontfix.
- **`priority:*`** — critical, important, normal, minor.
- **`type:*`** — bug, feature, documentation, task, refactor, performance, test, security, a11y, design, improvement, release, etc.
- **`area:*`** — content, theme, navigation, forms, ci, deployment, dependencies, analytics, woocommerce, etc.
- **`comp:*`** — block-editor, block-json, theme-json, templates, patterns, typography, spacing, etc.
- **Context labels:** `env:*`, `compat:*`, `cpt:*`, `lang:*`, plus repo‑specific `phase:*`, `page:*`, `device:*`, `layout:*`, `template:*`, etc.
- **Meta & release labels:** `meta:needs-changelog`, `meta:has-pr`, `meta:no-issue-activity`, `meta:no-pr-activity`, `meta:stale`, `release:patch`, `release:minor`, `release:major`, `release:hotfix`.
- **Contributor labels:** `contrib:good-first-issue`, `contrib:help-wanted`, `contrib:discussion`.

See ../../../../../../.github/labels.yml for the up-to-date, authoritative list.

---

## Minimum Required Labels per Issue

- **One** `status:*` (e.g., `status:needs-triage`)
- **One** `priority:*` (e.g., `priority:normal`)
- **One** `type:*` (e.g., `type:bug`)
- **At least one** `area:*` or `comp:*` (e.g., `area:ci`)
- **Meta/context labels** as needed (e.g., `meta:needs-changelog`, `phase:6`)

These are **enforced automatically** by the unified labelling agent.

---

## Colour System

Labels use a consistent colour palette for rapid scanning and workflow automation.
Colours are assigned by family and purpose; see `../../../../../../.github/labels.yml` for mapping.

---

## Automation

- **Issue labelling, status, type, and standardisation** are handled by issue-template defaults and the **unified agent and workflow** ([labeling.agent.js](../../../../../../scripts/agents/labeling.agent.js), [labeling-unified.yml](../../../../../../.github/workflows/labeling-unified.yml)).
- **Default labels** are applied and enforced on all issues.
- **Label conflicts and non-canonical labels** are removed or migrated automatically.

---

## Changelog & Release Labels

- PRs/issues affecting user-facing features must include `meta:needs-changelog` or a canonical changelog label.
- Release labels (`release:patch`, `release:minor`, etc.) are required for all shipping PRs.

---

## Sample: Issue Label Front Matter

```yaml
labels:
  - status:needs-triage
  - priority:normal
  - type:bug
  - area:ci
  - meta:needs-changelog
```

---

## Usage Notes

- Keep exactly one `status:*` and one `priority:*` on every issue.
- All labeling is **automated and enforced**; maintainers may adjust as needed.
- For a full list of canonical labels and colors, see [labels.yml](../../../../../../.github/labels.yml).

---

*Maintained by the 🤖 LightSpeedWP Automation Team*
