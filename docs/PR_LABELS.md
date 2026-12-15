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

> **Note:** PR `type:*` labels are router-owned for configured branch types on every base branch; unknown types require manual classification. For PRs targeting `develop`, branch-derived priority and file-derived `area:*`/`lang:*` labels are labeler-owned, and status/fallback priority defaults are agent-owned. Canonical definitions remain in ../.github/labels.yml.

---

## Purpose

Defines the org-wide standard for high-signal, automated **PR labelling** for review routing, release hygiene, and search in LightSpeed projects.
Use this reference for consistent, correct PR labels and full alignment with automation.

---

## Branch Prefixes

Every PR should use a standard branch prefix for correct label and template automation:

| Prefix    | Purpose                    | Maps to Type / Label | PR Template                                    |
| --------- | -------------------------- | -------------------- | ---------------------------------------------- |
| feat/     | New feature or enhancement | feature              | .github/PULL_REQUEST_TEMPLATE/pr_feature.md    |
| fix/      | Bugfix or regression       | bug                  | .github/PULL_REQUEST_TEMPLATE/pr_bug.md        |
| revert/   | Revert a previous commit  | bug                  | .github/PULL_REQUEST_TEMPLATE/pr_bug.md        |
| hotfix/   | Emergency production fix   | release              | .github/PULL_REQUEST_TEMPLATE/pr_hotfix.md     |
| release/  | Release prep/deployment    | release              | .github/PULL_REQUEST_TEMPLATE/pr_release.md    |
| refactor/ | Internal code refactoring  | refactor             | .github/PULL_REQUEST_TEMPLATE/pr_refactor.md   |
| chore/    | Maintenance/hygiene tasks  | chore                | .github/PULL_REQUEST_TEMPLATE/pr_chore.md      |
| task/     | Scoped project/epic work   | task                 | .github/PULL_REQUEST_TEMPLATE/pr_task.md       |
| docs/     | Documentation changes      | documentation        | .github/PULL_REQUEST_TEMPLATE/pr_docs.md       |
| ci/       | CI/CD or workflow changes  | ci                   | .github/PULL_REQUEST_TEMPLATE/pr_ci.md         |
| deps/     | Dependency updates         | dependencies         | .github/PULL_REQUEST_TEMPLATE/pr_dep_update.md |
| test/     | Add or update tests        | test                 | .github/PULL_REQUEST_TEMPLATE/pr_test.md       |
| design/   | Design system or UI changes| design               | .github/PULL_REQUEST_TEMPLATE/pr_design.md     |
| a11y/     | Accessibility improvements | a11y                 | .github/PULL_REQUEST_TEMPLATE/pr_a11y.md       |
| audit/    | Audit or compliance review | audit                | .github/PULL_REQUEST_TEMPLATE/pr_audit.md      |
| security/ | Security fixes/hardening   | security             | .github/PULL_REQUEST_TEMPLATE/pr_security.md   |
| aiops/    | AI-assisted operations     | aiops                | .github/PULL_REQUEST_TEMPLATE/pr_aiops.md      |
| epic/     | Epic completion or merge   | epic                 | .github/PULL_REQUEST_TEMPLATE/pr_epic.md       |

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

- For configured branch types, PR `type:*` assignment is handled by the **branch/template router** ([pr-template-router.js](../scripts/pr-template-router.js)).
- **Branch-priority and file-owned `area:*`/`lang:*` rules** for `develop`-targeted PRs are defined in [labeler.yml](../.github/labeler.yml). The syncing labeler must not declare router-owned PR type labels.
- On `develop`-targeted PRs, the labelling agent automatically removes or migrates non-canonical and legacy labels.

---

## Release & Changelog Process

- All PRs affecting user-facing features/fixes must include a valid changelog label; on `develop`-targeted PRs, the labelling agent adds `meta:needs-changelog` when missing.
- Only one `status:*` and one `release:*` label per PR.
- See [labels.yml](../.github/labels.yml) for the current canonical options.

---

## Usage Notes

- PR type is router-assigned for configured branch types on every base branch; unknown types require manual classification. On `develop`-targeted PRs, status, priority and file-owned labels are automated and validated; maintainers may adjust labels within the repository taxonomy. Linear classification remains independent.
- For a full list of canonical PR labels and colours, see [labels.yml](../.github/labels.yml).

---

## References

- [labels.yml](../.github/labels.yml)
- [branch-labels.yml](../.github/branch-labels.yml) and [pr-template-router.js](../scripts/pr-template-router.js)
- [labeler.yml](../.github/labeler.yml)
- [issue-types.yml](../.github/issue-types.yml)
- [labeling-agent.agent.md](../agents/labeling-agent.agent.md)
- [labeling-unified.yml](../.github/workflows/labeling-unified.yml)
- [Labeling Strategy](./LABEL_STRATEGY.md)
- [Automation Governance](./AUTOMATION_GOVERNANCE.md)

---

*PR type labels are router-owned for configured branch types on every base branch; unknown types require manual classification. Labeler and agent defaults apply to PRs targeting `develop`.*

_Built by 🧱 LightSpeedWP with ☕, 🚀, and open-source spirit!_
[Contributors](https://github.com/lightspeedwp/.github/graphs/contributors)
