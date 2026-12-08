---
file_type: 'documentation'
title: 'Feature Specification: Fix release-agent theme/plugin detection and version bumping'
description: 'Fix release-agent theme/plugin detection, version bumping, formatting, push order and PR base.'
version: 'v0.2'
last_updated: '2026-12-07'
author: 'LightSpeed Team'
maintainer: 'LightSpeed Team'
owners: ['LightSpeed Team']
tags: ['release-agent', 'wordpress', 'automation', 'ci']
status: 'draft'
stability: 'experimental'
domain: 'generic'
language: 'en-GB'
---

# Feature Specification: Fix release-agent theme/plugin detection and version bumping

**Feature Branch**: `feature/git-3060-fix-release-agent-detect-themes-and-plugins`

**Created**: 2026-12-04

**Status**: Draft

**Input**: Handover for GIT-3060 (lightspeedwp/.github#4194). Reproduce reported defects in release-agent, then fix detection order, version file coverage, formatting preservation, git push-before-PR, and PR base selection.

## Context

The release-agent (`agents/release-agent`) is used to bump versions and open release PRs across repo types. Real usage on `kwv-theme-2026` and `kwv-enhancements` (2026-12-04) revealed multiple defects: incorrect repo-type detection order, incomplete version bump targets, formatting breakage in `package.json`, missing push before PR creation, and hard-coded PR base branch.

Phase 1 reproduction (this worktree, temp fixtures) confirmed the reported symptoms and additional defects (e.g. `gitOps` using `process.cwd()` instead of `repoRoot`, theme repos with `readme.txt` not bumped, plugin PHP constants like `*_VERSION` not bumped).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Correct detection for WordPress themes/plugins (Priority: P1)

When running the release workflow in a WordPress theme or plugin repository, the agent detects the correct repo type (theme/plugin) even if `VERSION` and `package.json` also exist, and does not misclassify as control-plane.

**Acceptance Scenarios**:

1. **Given** a repo with `.github/`, `VERSION`, `package.json`, and `style.css` (Theme Name), **When** detection runs, **Then** the repo is classified as theme (or the intended WP type per policy), not control-plane, and version targets include theme/plugin files as applicable.
2. **Given** a theme repo with `style.css`, `readme.txt`, and optionally `package.json`, **When** release runs, **Then** `style.css` Version and `readme.txt` Stable tag (when it holds a valid SemVer value) are updated (and `package.json` when present; an invalid version there is a validation error, not skipped).
3. **Given** a plugin repo with a main PHP file containing a Plugin Name header, **When** release runs, **Then** the plugin header Version and `readme.txt` Stable tag (when it holds a valid SemVer value) are updated; the plugin's own `*_VERSION` constant is updated when its name is built from the plugin file name and it holds the previous version, and the release refuses when ownership is ambiguous.

---

### User Story 2 - Safe, clear version validation and formatting (Priority: P1)

Version validation errors clearly name the file, the found value, and the expected format with a fix hint. `package.json` changes preserve original indentation and line endings and change only the version line/field as much as practical.

**Acceptance Scenarios**:

1. **Given** a `package.json` with missing `version` or non-semver `version` (e.g. `"1.0"`), **When** validation runs, **Then** the error message names `package.json`, shows the found value, states the expected SemVer format, and gives a remediation hint.
2. **Given** a `package.json` using tabs (or a non-2-space style), **When** version is bumped, **Then** the file's indentation style and EOL style are preserved and the diff is limited to the version field change.

---

### User Story 3 - Reliable git + PR flow (Priority: P1)

The release branch/bump commit is pushed to the remote before opening a PR. The PR base branch is resolved from the repository default branch (or explicit config) rather than hard-coded to `develop`, so repos with only `main` or `master` work.

**Acceptance Scenarios**:

1. **Given** a successful local bump commit on a release branch, **When** the workflow proceeds to PR creation, **Then** the branch (and commit) exist on the remote before `gh pr create` is called.
2. **Given** a repo whose default branch is `main` (or `master`), **When** creating the release PR, **Then** the base branch matches the repo default (or configured override) and PR creation does not fail solely due to a hard-coded `develop` base.

---

### User Story 4 - Regression protection (Priority: P2)

Automated tests and CI guardrails prevent regressions for the above behaviours.

**Acceptance Scenarios**:

1. **Given** the test suite, **When** run in CI, **Then** fixture-driven tests cover detection order, per-repo version targets, formatting preservation, push-before-PR behaviour, and base-branch resolution.
2. **Given** changes under `agents/release-agent/**`, **When** CI runs, **Then** the release-agent test suite is executed (and a guard exists to keep adapter/version-target manifests in sync).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST define a deterministic repository type detection order that correctly identifies WordPress themes and plugins when co-located with control-plane markers, per agreed policy documented in the plan. When a repository has both a theme header in `style.css` and a plugin header, theme detection wins; this precedence is the documented policy.
- **FR-002**: For WordPress themes, the system MUST update version strings in all in-scope theme version targets (at minimum `style.css` Version and `readme.txt` Stable tag when present and a valid SemVer value; `package.json` when present and valid; an invalid version stops the release before any file is written) using the same logical version.
- **FR-003**: For WordPress plugins, the system MUST update version strings in all in-scope plugin version targets (at minimum plugin header Version and `readme.txt` Stable tag when present and a valid SemVer value; `package.json` when present), and MUST update the plugin's own `*_VERSION` constant when its name is built from the plugin file name and it holds the previous version, refusing when ownership is ambiguous.
- **FR-004**: Version validation MUST produce actionable errors that include the file path, the found value (or absence), the expected format, and a short remediation hint.
- **FR-005**: `package.json` edits MUST preserve existing indentation style and line-ending conventions and minimise unrelated diff noise (change only the version field/value).
- **FR-006**: Git operations used by the release workflow MUST operate on the provided `repoRoot` (not implicitly on process working directory) for all relevant steps.
- **FR-007**: Before creating a pull request, the workflow MUST ensure the release branch and bump commit are published to the configured remote (or fail fast with a clear error).
- **FR-008**: Pull request base branch MUST be resolved from the repository's default branch (via API/CLI) with an optional override, not unconditionally `develop`.
- **FR-009**: The implementation MUST include fixture-driven regression tests for the defects listed in the handover and Phase 1 findings.
- **FR-010**: CI MUST run release-agent tests when `agents/release-agent/**` changes and include a guard against missing version-target declarations where applicable.

### Key Entities

- **Repo adapter / type config**: Detection result and ordered list of version target descriptors for a repository type.
- **Version target**: A file + locator strategy (regex/field path) + update rule, including formatting constraints.
- **Release workflow run**: Inputs (scope, repoRoot, dry-run), state (detected type, versions, git/PR outcomes), and emitted errors.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In automated tests, 100% of defined fixture cases for theme/plugin/control-plane detection and mixed-marker repos produce the expected repo type and version target set.
- **SC-002**: In automated tests, version bump operations produce diffs that change only intended version lines/fields for all covered fixtures (including tab-indented `package.json`).
- **SC-003**: In automated tests, PR creation is attempted only after a successful push of the bump commit (or the workflow fails before PR creation with a clear error).
- **SC-004**: In automated tests, base branch resolution selects the repository default branch for `main`/`master`-only repos (or configured override) with no hard-coded `develop` assumption.
- **SC-005**: Release-agent test suite runs in CI for changes under `agents/release-agent/**` and fails on regressions covered by the new tests.

## Assumptions

- The default branch for this repository is `develop` (per handover), but target repositories may use `main` or `master`; the tool must not assume `develop`.
- Semantic versioning (SemVer 2.0.0) is the expected version format unless explicitly stated otherwise by repo conventions; non-semver inputs must yield clear errors, except the optional `readme.txt` Stable tag, which is left unchanged when it is not a version (for example `trunk`).
- PHP version constant updates (e.g. `*_VERSION`) follow filename ownership: a constant is updated only when every `_` segment is a prefix of the matching plugin file-name segment (or the whole file name is run together, e.g. `my-plugin.php` -> `MYPLUGIN_VERSION`) and it holds the previous version. When qualifying constants hold the previous version but ownership is unresolved (none or several are owned), the release refuses with a message and stops before writing; a single owned constant is updated even if an unowned constant holds the same version. No manifest is required.
- Phase 2 operations in the broader release flow (merge/tag/release automation beyond push+PR groundwork) remain coordinated with #4195 unless tightly coupled.
