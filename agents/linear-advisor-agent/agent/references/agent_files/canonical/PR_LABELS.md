---
file_type: documentation
title: PR Labelling Guide
description: Canonical pull request label ownership, branch mapping and automation guidance.
version: '1.0'
author: LightSpeed Team
maintainer: LightSpeed Team
status: active
last_updated: '2026-11-30'
owners: ["lightspeedwp/maintainers"]
tags: ["labelling", "labels", "pull-requests", "automation"]
---

# .github/PR_LABELS.md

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

> **Note:** PR `type:*` labels are router-owned for configured branch types on every base branch; unknown types require manual classification. For PRs targeting `develop`, branch-derived priority and file-derived `area:*`/`lang:*` labels are labeler-owned, and status/fallback priority defaults are agent-owned. Canonical definitions remain in ../../../../../../.github/labels.yml.

---

## Purpose

Defines the org-wide standard for high-signal, automated **PR labelling** for review routing, release hygiene, and search in LightSpeed projects.
Use this reference for consistent, correct PR labels and full alignment with automation.

---

## Branch Prefixes

Use `.github/branch-types.yml` for PR templates and `.github/branch-labels.yml` for one branch-derived `type:*` on configured branch types. Unknown types use the fallback template without an automatic type. Do not duplicate PR type rules in `.github/labeler.yml` or PR-template frontmatter.

---

## PR Templates & Usage

- Select the correct template for your PR type.
- For configured branch types, the router assigns `type:*` for every base branch; unknown types require manual classification; for `develop`-targeted PRs, the labelling agent and file labeler set the remaining defaults.
- Each PR must have:
  - Exactly one `status:*` (e.g., `status:needs-review`)
  - Exactly one `priority:*`
  - Exactly one `type:*`
  - At least one `area:*` or `comp:*`
  - A canonical release label (`release:patch`, etc.) for shipping PRs

---

## Label Automation

- For configured branch types, PR `type:*` assignment is handled by the **branch/template router** ([pr-template-router.js](../../../../../../scripts/pr-template-router.js)).
- **Branch-priority and file-owned `area:*`/`lang:*` rules** for `develop`-targeted PRs are defined in [labeler.yml](../../../../../../.github/labeler.yml). The syncing labeler must not declare router-owned PR type labels.
- On `develop`-targeted PRs, the labelling agent automatically removes or migrates non-canonical and legacy labels.

---

## Release & Changelog Process

- All PRs affecting user-facing features/fixes must include a valid changelog label; on `develop`-targeted PRs, the labelling agent adds `meta:needs-changelog` when missing.
- Only one `status:*` and one `release:*` label per PR.
- See [labels.yml](../../../../../../.github/labels.yml) for the current canonical options.

---

## Usage Notes

- PR type is router-assigned for configured branch types on every base branch; unknown types require manual classification. On `develop`-targeted PRs, status, priority and file-owned labels are automated and validated; maintainers may adjust labels within the repository taxonomy. Linear classification remains independent.
- For a full list of canonical PR labels and colours, see [labels.yml](../../../../../../.github/labels.yml).

---

## References

- [labels.yml](../../../../../../.github/labels.yml)
- [branch-labels.yml](../../../../../../.github/branch-labels.yml) and [pr-template-router.js](../../../../../../scripts/pr-template-router.js)
- [labeler.yml](../../../../../../.github/labeler.yml)
- [issue-types.yml](../../../../../../.github/issue-types.yml)
- [labeling.agent.md](../../../../../labeling-agent.agent.md)
- [labeling-unified.yml](../../../../../../.github/workflows/labeling-unified.yml)
- [Labeling Strategy](./LABEL_STRATEGY.md)
- [Automation Governance](../../../../../../docs/AUTOMATION_GOVERNANCE.md)
