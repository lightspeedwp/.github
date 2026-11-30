---
file_type: documentation
title: Labelling Governance
description: Unified labelling and metadata governance system for issues, PRs, and discussions
version: "1.0.1"
created_date: 2026-08-04
last_updated: '2026-11-30'
author: LightSpeed Team
maintainer: LightSpeed Team
domain: governance
stability: stable
tags:
  - labelling
  - workflows
  - governance
---

# Labelling Governance

## Overview

**Labelling Governance** is a unified GitHub Actions workflow that consolidates labelling, metadata enforcement, and label hygiene across issues, discussions and `develop`-targeted pull requests. It replaces 3 legacy workflows with a single, maintainable governance system.

### What Changed

| Component | Before | After |
|-----------|--------|-------|
| Workflows | 3 separate files | 1 workflow with scoped jobs |
| Files consolidated | `labeling.yml`, `dependabot-security-label.yml`, `issue-close-label-hygiene.yml` | `.github/workflows/labeling-unified.yml` |
| Maintenance surface | High | Low |

---

## Workflow Architecture

### File Location

`.github/workflows/labeling-unified.yml`

### Triggers

- **Pull requests:** `develop` only; `opened`, `edited`, `synchronize`, `reopened`, `ready_for_review`, `labeled`, `unlabeled`.
- **Issues:** `opened`, `edited`, `reopened`, `typed`, `untyped`.
- **Discussions:** `created`, `edited`, `answered`.
- **Schedule:** daily at `17 5 * * *` for read-only cleanup/audit.
- **Manual dispatch:** accepts only `dry_run`; it has no issue or PR payload to label.

### Permissions

The workflow declares `contents: read` at the top level. Jobs request additional `issues: write` or `pull-requests: write` only where they mutate labels.

### Jobs

1. **`validate` — Validate configs (read-only)**
   - Runs for pull requests, schedules and manual dispatches.
   - Validates labelling configs, runs the label ownership contract suite and scans templates for unknown labels.

2. **`file-labels` — File/branch labels (PRs)**
   - Runs for pull requests unless `meta:skip-labeling` is present.
   - Applies `.github/labeler.yml` with `sync-labels: true` for branch-priority and file-derived area/lang labels.

3. **`issue-labels` — Issue labels by type (T018)**
   - Runs only when an actor other than `github-actions[bot]` opens an issue.
   - Applies `status:needs-triage` and collects metrics.

4. **`scheduled-cleanup` — Scheduled label cleanup (T019)**
   - Runs on schedule, or on manual dispatch when `dry_run` is not `false`.
   - Produces a read-only audit and metrics; it does not target a specific issue or PR.

5. **`agent-labels` — Labelling agent (issues/PRs)**
   - Is eligible after validation for issue, PR, discussion, schedule and manual events, excluding `github-actions[bot]` and `[skip labeling]` commits.
   - Executes `scripts/agents/run-labeling-agent.js` only when the event supplies an issue or PR, then uploads `.github/reports/labeling/` as an artifact.
   - A context-free scheduled or manual run returns without labelling an item.

---

## Configuration Files

### Labels Configuration (`.github/labels.yml`)

Canonical source of truth for all labels. Validated by the `validate` job; the registry is locked and changes require explicit approval.

**Structure:**

```yaml
labels:
  type:
    - name: type:feature
      color: '#0075ca'
      description: New feature or capability
    - name: type:bug
      color: '#d73a49'
      description: Bug or defect
    # ... more labels
```

### Issue Types Configuration (`.github/issue-types.yml`)

Defines issue type categories and their associated labels.

### PR Router and File Labeler Rules

PR type defaults live in `.github/branch-labels.yml`; branch-priority and file-owned area/lang rules live in `.github/labeler.yml`.

**Router example:**

```yaml
branch_labels:
  feat:
    default_labels:
      - type:feature
```

**File labeler example:**

```yaml
'area:documentation':
  - changed-files:
      - any-glob-to-any-file:
          - 'docs/**'
```

---

## Environment Variables

| Variable | Purpose | Default |
|----------|---------|---------|
| `LABELS_CONFIG` | Path to labels configuration | `.github/labels.yml` |
| `ISSUE_TYPES_CONFIG` | Path to issue types config | `.github/issue-types.yml` |
| `LABELER_RULES` | Path to labeler rules | `.github/labeler.yml` |

---

## Manual Triggering

Manual dispatch supports configuration validation and read-only audit only:

```bash
gh workflow run labeling-unified.yml -f dry_run=true
```

- **`dry_run`** defaults to `true`. Manual dispatch cannot label an item regardless of its value because no issue or PR payload is supplied.
- There is no `report_commit` input.
- A manual dispatch has no issue or PR number, so the labelling agent does not modify an item.
- To test a specific item, use its normal event path: open, edit, synchronise or reopen a `develop`-targeted PR, or open/edit/reopen/type an issue.

---

## Monitoring & Reporting

### Execution Reports

The `agent-labels` job uploads `.github/reports/labeling/` as `labeling-report-{run_id}` when a report is present. Reports can contain:

- Labels applied
- Skipped items (and reasons)
- Errors or warnings
- Summary statistics

### Artifacts

Reports are automatically uploaded as GitHub Actions artifacts for retention following the `YYYY-MM-DD-{descriptor}.md` naming convention.

### Logs

Full execution logs available in **Actions** tab under **Labelling • Unified Governance**.

---

## Troubleshooting

### Labels Not Applied

1. **Check schema validation** — Run the `validate` job manually with `dry_run=true` to see validation errors
2. **Review labeler rules** — Ensure `.github/labeler.yml` contains applicable rules
3. **Check label existence** — Verify labels exist in `.github/labels.yml`
4. **Review permissions** — Ensure workflow has `issues: write` and `pull-requests: write`

### Dependabot Label Missing

There is no dedicated Dependabot job in `labeling-unified.yml`. Inspect `.github/labeler.yml` and the labelling agent rules, and configure any Dependabot-specific label explicitly.

### Status Labels Not Removed on Close

`labeling-unified.yml` has no issue `closed` trigger or close-cleanup job. Status changes are handled by the labelling agent on supported issue events or by maintainers.

---

## Operational Characteristics

| Job | Current operation |
| --- | --- |
| `validate` | Config, contract and template validation |
| `file-labels` | Branch-priority and file-derived PR labels |
| `issue-labels` | New-issue triage label and metrics |
| `scheduled-cleanup` | Read-only audit and metrics |
| `agent-labels` | Issue/PR labelling and report artifact |

There is no current label-sync, Dependabot-detection or issue-close cleanup job. Measure actual workflow duration from Actions rather than relying on a fixed savings percentage.

---

## Related Files

- **Workflow:** `.github/workflows/labeling-unified.yml`
- **Labels Config:** `.github/labels.yml`
- **Issue Types:** `.github/issue-types.yml`
- **Labeler Rules:** `.github/labeler.yml`
- **Scripts:** `scripts/agents/` (labelling agent implementation)
- **Validation:** `scripts/validation/validate-labeling-configs.cjs`

---

## Related Issues & Epics

- **Epic #1227** — GitHub Workflows Consolidation Initiative
- **Issue #1324** — Phase 3.3: Cleanup & Deprecate Legacy Workflows
- **Phase 3.1** — Create labeling-unified.yml ✅
- **Phase 3.2** — Integration testing ✅
- **Phase 3.3** — Deprecation & cleanup ✅

---

## FAQ

### Why consolidate 3 workflows into 1?

**Answer:** Reduces complexity, improves maintainability, eliminates logic duplication, and reduces the maintenance surface. A single source of truth for labelling rules is easier to update and monitor.

### Can we still use the old workflows?

**Answer:** No. The old workflows (`dependabot-security-label.yml`, `issue-close-label-hygiene.yml`) have been retired or archived. All labelling is now handled by `labeling-unified.yml`.

### How do we add a new label?

**Answer:**

1. Add label definition to `.github/labels.yml`
2. Create labelling rules in `.github/labeler.yml` (if pattern-based)
3. Test with manual workflow dispatch using `dry_run=true`
4. Commit changes to develop

### What happens if the workflow fails?

**Answer:**

1. Check the Actions log for errors
2. Verify config files are valid YAML
3. Check that referenced labels exist
4. Review permission scopes
5. If needed, manually apply labels or re-trigger the workflow

### Can we disable individual jobs?

**Answer:** Yes, by modifying the `if:` condition in the job definition. However, avoid disabling jobs without clear reason—keep all jobs active for complete label coverage.

---

## Maintenance

### Regular Tasks

- **Weekly:** Review execution reports in `.github/reports/labeling/` for anomalies
- **Monthly:** Audit label usage and clean up unused labels
- **Quarterly:** Review labeler rules for accuracy and coverage

### Update Process

1. Edit configuration files (`.github/labels.yml`, etc.)
2. Test changes with manual dispatch using `dry_run=true`
3. Commit to `develop` (auto-triggers on push)
4. Monitor execution reports

---

*Maintained by LightSpeedWP · Built with ☕, 🚀, and open-source spirit!*

_Built by 🧱 LightSpeedWP with ☕, 🚀, and open-source spirit!_
[Contributors](https://github.com/lightspeedwp/.github/graphs/contributors)
