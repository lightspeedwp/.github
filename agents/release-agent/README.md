---
file_type: readme
title: Release Agent
description: Portable agent for multi-repository version management and release automation
version: '1.1.0'
last_updated: '2026-12-09'
owners:
  - Ash Shaw
tags:
  - agent
  - release
  - version-management
  - portable
---

# Release Agent

> **Library and compatibility export.** The documented command is
> `node scripts/agents/release.agent.js --scope=<patch|minor|major> [--dry-run]`.
> This module is kept for `releaseWorkflow()` and `releasePhase2()` and is
> deprecated for CLI use.
>
> The shell flow of the documented command tags and publishes after opening the
> release PR. For the production promotion use Phase 2 (`releasePhase2()`), as
> [docs/RELEASE_PROCESS.md](../../docs/RELEASE_PROCESS.md) describes.

Portable, production-grade agent for managing releases across multiple repository types (control plane, WordPress plugins, WordPress themes).

## Overview

The Release Agent automates both halves of a release.

**Phase 1** (`releaseWorkflow()`), the release preparation workflow:

1. **Detect** repository type (control-plane, plugin, or theme)
2. **Validate** version consistency across all version files
3. **Bump** versions (major/minor/patch) across all files
4. **Commit** version changes with proper messaging
5. **Push** the version-bump commit to origin, then **Create PR** against `baseBranch` or the repository's default branch (no hard-coded `develop`)

**Phase 2** (`releasePhase2()`), the release execution after that PR merges:

1. **Verify** the Phase 1 PR is merged, CI on the release head is green, and `VERSION` matches
1. **Check drift**: stop when production has commits the integration branch does not
1. **Merge** integration → production through a PR with a merge commit (never squash, never deleting the integration branch)
1. **Tag** the production merge commit with an annotated `vX.Y.Z` (an existing tag is never moved)
1. **Publish** a GitHub Release from the changelog section plus a compare link, condensed to fit GitHub's 125,000-character limit
1. **Dry run** with `dryRun: true`: fetches both branches (updating local remote-tracking refs) and reports planned actions, but does not merge, tag or publish

> Phase 2 requires `VERSION` on the integration head, even when `options.version` is supplied. This does not change Phase 1's optional-`VERSION` guidance for plugins and themes. One exception: a retry with `productionPrNumber` after the production merge landed checks the recorded integration parent, so `VERSION` may already be gone from the integration head.
>
> When Phase 2 will follow, run Phase 1 with `baseBranch: 'develop'`: Phase 2 promotes `develop` to production, so the release PR must target `develop`, not the repository's default `main`.

```mermaid
flowchart TD
  accTitle: Release workflow
  accDescr: Detect the repository type, validate versions, resolve and verify the PR base, preflight, bump, commit, push, and open the PR.
  A[Detect repo type] --> B[Detect version files]
  B --> C[Validate version consistency]
  C -->|invalid| X[Fail before writing]
  C -->|valid| D[Resolve PR base and verify it on the PR target]
  D --> E[Preflight constants and header window]
  E --> F[Bump versions]
  F --> G[Stage and commit]
  G --> H[Push release branch]
  H --> I[Create PR against the resolved base]
```

Text alternative: detect the repository type, detect the version files, validate that they agree (stop on a mismatch), resolve the pull request base and verify it on the target repository, preflight the version constants and the header window, bump the versions, stage and commit, push the release branch, then create the pull request against the resolved base.

Phase 2 continues after that PR is merged:

```mermaid
flowchart TD
  accTitle: Phase 2 release execution
  accDescr: Verify the merged release PR, green CI and matching VERSION, then validate the changelog section, merge integration into production with a merge commit, compile and validate the release notes, tag the merge commit and publish the release.
  A[PR merged, CI green, VERSION] -->|not ready| X[Refuse and report]
  A --> C{Changelog section exists on integration?}
  C -->|no| Z2[Stop before production changes]
  C -->|yes| D[Open or reuse promotion PR]
  D --> E[Merge commit; keep integration branch]
  E --> F[Compile and condense notes]
  F --> G[Annotated tag on merge commit]
  G --> H[Create GitHub Release]
```

Plain-text alternative: verify the Phase 1 pull request is merged, the CI checks are green and `VERSION` matches; stop before production changes when the version's changelog section is missing; open or reuse the integration-to-production pull request and merge it with a merge commit while keeping the integration branch; compile and condense the release notes; tag the merge commit and create the GitHub Release.

Production drift is a separate recovery path:

```mermaid
flowchart TD
  accTitle: Phase 2 production drift recovery
  accDescr: When production has commits integration lacks, retry with the completed productionPrNumber if the production merge already landed, otherwise stop. A retry must validate with no extra drift before notes resume.
  B{Production has commits integration lacks?} -->|no| P[Continue with normal promotion]
  B -->|yes| Y{Production merge already completed?}
  Y -->|yes| R[Retry with productionPrNumber]
  Y -->|no| Z[Stop and report drift]
  R --> V{Promotion valid, no extra drift?}
  V -->|yes| F[Resume at notes]
  V -->|no| W[Stop: reconcile tag and drift]
```

Plain-text alternative: when production has commits integration lacks, retry with the completed `productionPrNumber` only if the production merge already landed, and resume note compilation only when the promotion validates with no extra drift; otherwise stop and report the drift.

Supports:

- Control-plane repositories (`.github`; `VERSION` and `package.json` optional)
- WordPress plugins (plugin header required; `readme.txt` Stable tag bumped when present)
- WordPress themes (`style.css` header required; `readme.txt` Stable tag bumped when present)

## Architecture

```text
agents/release-agent/
├── release.agent.js          # Main orchestrator (CommonJS)
├── package.json
├── README.md
└── includes/
    ├── repoDetector.cjs      # Repo type detection
    ├── versionManager.cjs    # Version file handling
    ├── headerPatterns.cjs    # Shared WordPress header matching
    ├── gitOps.cjs            # Git operations
    ├── githubOps.cjs         # GitHub API
    ├── releaseNotes.cjs      # Release notes compilation and condensing
    └── tests/
        ├── constantCorpus.test.cjs
        ├── git3060Reproduction.test.cjs
        ├── githubOpsNoLegacy.test.cjs
        ├── headerHandling.test.cjs
        ├── helpersSafety.test.cjs
        ├── rebaseEvidence.test.cjs
        ├── releaseNotes.test.cjs
        ├── releasePhase2.test.cjs
        ├── releaseWorkflow.regression.test.cjs
        ├── remoteParsing.test.cjs
        ├── repoDetector.test.cjs
        ├── versionManager.test.cjs
        └── versionProperties.test.cjs
```

## Usage

All examples in this section run from this directory (`agents/release-agent/`), so `require('./release.agent.js')` resolves; adjust the path if you run them elsewhere.

### Basic Release (Patch Version)

```javascript
const { releaseWorkflow } = require('./release.agent.js');

(async () => {
  const result = await releaseWorkflow({
    scope: 'patch', // 'patch', 'minor', or 'major'
    message: 'Bug fixes and improvements',
    // The root of the repository being released, not the release-agent directory.
    repoRoot: '/path/to/the/repository-being-released',
    // When Phase 2 will promote develop, the PR must target develop.
    baseBranch: 'develop',
  });

  console.log(result);
  // {
  //   currentVersion: '1.2.3',
  //   newVersion: '1.2.4',
  //   prDevelop: { number: 42, url: '...' },
  //   status: 'success',
  //   message: 'Release v1.2.4 ready...'
  // }
})();
```

### Dry Run (No Side Effects)

```javascript
const { releaseWorkflow } = require('./release.agent.js');

(async () => {
  const result = await releaseWorkflow({
    scope: 'minor',
    dryRun: true, // No commits or PRs created
    repoRoot: '/path/to/the/repository-being-released',
  });
  console.log(result); // the planned bump, PR and labels
})();
```

### Phase 2: Execute the release after the PR merges

```javascript
const { releasePhase2 } = require('./release.agent.js');

(async () => {
  const result = await releasePhase2({
    // The root of the repository being released, not the release-agent directory.
    repoRoot: '/path/to/the/repository-being-released',
    prNumber: 42, // the merged Phase 1 release PR
    integrationBranch: 'develop',
    productionBranch: 'main', // or 'master'
    dryRun: false,
  });

  if (result.status === 'failed') {
    console.error(result.message); // the real gh/git error, not a swallowed one
  }
})();
```

### Phase 2 dry run

```javascript
const { releasePhase2 } = require('./release.agent.js');

(async () => {
  const result = await releasePhase2({
    repoRoot: '/path/to/the/repository-being-released',
    prNumber: 42,
    dryRun: true,
  });
  // Fetches both branches (updating local remote-tracking refs) and reports
  // planned actions: nothing is merged, tagged or published.
  console.log(result.steps); // review the plan before a live run
})();
```

### Validate Before Release

```javascript
const { validateRelease } = require('./release.agent.js');

(async () => {
  const validation = await validateRelease({
    repoRoot: '/path/to/the-repository-being-released',
  });

  if (!validation.isValid) {
    console.error('Release validation failed:', validation.errors);
  }
})();
```

## Supported Repository Types

### Control-Plane (`.github`)

**Required files:**

- `VERSION` — Plain text version file
- `package.json` — npm package manifest

**Example:**

```
repository/
├── .github/           # Marker for control-plane
├── VERSION            # "1.0.0"
├── package.json       # { "version": "1.0.0" }
└── ...
```

### WordPress Plugin

**Required files:**

- `{plugin}.php` — PHP file with plugin header (`Plugin Name`, `Version`)

**Declared fields:**

- `readme.txt` — when present, its `Stable tag` must be a version and is bumped with the header
- `VERSION` and `package.json` — only when the target declares them coupled (see below)
- `define( '*_VERSION', ... )` constants that belong to the plugin — checked and updated automatically: the constant is resolved from the plugin file name (`my-plugin.php` → `MY_PLUGIN_VERSION`), a present constant must hold the release version, and an absent constant is optional

**Example:**

```
my-plugin/
├── my-plugin.php
│   ├── Plugin Name: My Plugin
│   └── Version: 2.0.0
└── readme.txt                 # Stable tag: 2.0.0
```

### WordPress Theme

**Required files:**

- `style.css` — CSS file with theme header (`Theme Name`, `Version`)

**Declared fields:**

- `readme.txt` — when present, its `Stable tag` must be a version and is bumped with the header
- `VERSION` and `package.json` — only when the target declares them coupled (see below)

### Coupled version files

`VERSION` and `package.json` take part in a WordPress release only when the target's own instructions declare them coupled. Add `.release-agent.json` at the component root:

```json
{ "versionFiles": ["VERSION", "package.json"] }
```

or a line in `AGENTS.md` / `CLAUDE.md`:

```text
Version files: VERSION, package.json
```

Without that declaration they are ignored: an independent `package.json` version is never compared or changed. A declared file that is missing is a problem, not a silent skip. A `Stable tag` of `trunk`, a missing field or a malformed value stops the release with a message naming the file and value.

Version constants are not coupled files and this declaration does not govern them. `versionManager` resolves the plugin's own constant from the plugin file name (`my-plugin.php` → `MY_PLUGIN_VERSION`, `kwv-enhancements.php` → `KWV_ENH_VERSION`) on every release: a constant that differs from the release version is set to it, a constant with a value that is not a literal version stops the release, and a plugin without one stays valid. Constants that do not belong to the plugin, such as bundled-library constants, are never changed.

## Version Files

### VERSION File

Plain text file containing semantic version:

```
1.2.3
```

### package.json

Standard npm manifest:

```json
{
  "version": "1.2.3"
}
```

### Plugin Header

PHP file with plugin header:

```php
<?php
/**
 * Plugin Name: My Plugin
 * Version: 1.2.3
 * Description: My plugin description
 */
```

### Theme Header

CSS file with theme header:

```css
/*
 * Theme Name: My Theme
 * Version: 1.2.3
 * Description: My theme description
 */
```

### readme.txt

WordPress plugin readme file:

```
=== My Plugin ===
Contributors: author
Stable tag: 1.2.3
```

## Version Bumping

### Semantic Versioning

Versions follow SemVer (X.Y.Z):

- **Patch** (1.2.3 → 1.2.4) — Bug fixes, minor changes
- **Minor** (1.2.3 → 1.3.0) — New features, backward compatible
- **Major** (1.2.3 → 2.0.0) — Breaking changes, major rewrites

### Validation Rules

1. All version files must exist and be readable
2. All version files must contain the same version
3. New version must be valid SemVer (X.Y.Z)
4. All version files must be writable before bumping

## API Reference

### `releaseWorkflow(options)`

Main release orchestrator.

**Configuration options:**

```javascript
{
  scope: 'patch' | 'minor' | 'major',  // Default: 'patch'
  dryRun: boolean,                      // Default: false
  message: string,                      // Release message (optional)
  repoRoot: string,                     // Default: process.cwd()
  baseBranch: string,                   // PR base (optional; default: GitHub's default branch)
}
```

**Returns:**

```javascript
{
  currentVersion: string,           // e.g. "1.2.3"
  newVersion: string,               // e.g. "1.2.4"
  prDevelop: {
    number: number,
    url: string,
  },
  status: 'success' | 'failed',
  message: string,
  steps: [
    { step: string, status: 'complete' | 'in-progress' | 'pending' | 'failed' },
    ...
  ],
}
```

### `releasePhase2(options)`

Executes the release after the Phase 1 PR is merged: verify, merge to production, tag and publish.

**Configuration options:**

```javascript
{
  repoRoot: string,                 // Default: process.cwd()
  prNumber: number | string,        // Required: merged Phase 1 release PR
  version: string,                  // Default: VERSION
  integrationBranch: string,        // Default: 'develop'
  productionBranch: string,         // Default: 'main'; pass 'master' for master-only repositories
  remote: string,                   // Default: 'origin'
  dryRun: boolean,                  // Default: false; nothing is merged, tagged or released
  repo: string,                     // owner/name override for links
  previousTag: string,              // Compare base; default: latest tag on production
  productionPrNumber: number,       // Reuse an integration → production PR
  requiredChecks: string[],        // Extra check names every release must report on the integration head
  publishDraft: boolean,            // Default: false; publish a draft release found for the tag
}
```

Set `requiredChecks` to the repository's lint and test check names. Without it
the gate still requires that every check reported on the integration head passes
and that at least one reports, but it cannot know which checks your repository
treats as mandatory. Each configured required check must also report and
succeed: a skipped required check is refused, not accepted as a result.

**Returns:**

```javascript
{
  dryRun: boolean,
  version: string,                  // e.g. "1.2.4" (no leading v)
  tag: null | string | {            // null before VERSION is read; "vX.Y.Z" if readiness fails after it
    name: string,                   // e.g. "v1.2.4"
    commit: string | null,          // null until the merge or tag exists
    object?: string,                // the tag object pushed, when one was
    created: boolean,
    existing: boolean,              // reported, never moved
    message: string,
  },
  integrationBranch: string,
  productionBranch: string,
  productionPr: {
    number: number | null,
    url: string | null,
    existing?: boolean,
    planned?: boolean,              // dry run
    alreadyPromoted?: boolean,      // production already contained the release
  },
  mergeCommit: string | null,       // production merge commit; null when a dry run could not create it
  release: {
    id: string,
    url: string,
    existing?: boolean,
    draft?: boolean,                // a draft was found and not published
    published?: boolean,            // the draft edit succeeded; not proof of publication
    verified?: boolean,             // the follow-up read confirmed a published release
    verificationError?: string,     // why the follow-up read was inconclusive
  } | null,                         // null when absent (e.g. a dry run with no release)
  releaseNotes: {
    condensed: boolean,             // true when GitHub's 125,000 limit forced condensing
    originalLength: number,
    length: number,
    compareLink: string,
    body: string,
  },
  drift: {
    drifted: boolean,
    message: string,
    resolution: string,
  },
  status: 'success' | 'failed',
  message: string,
  steps: [
    { step: string, status: 'complete' | 'in-progress' | 'pending' | 'failed' },
    ...
  ],
}
```

Fields are filled as the flow reaches them: a successful dry run can return `release: null` when no release exists, a pending dry run cannot provide a future `mergeCommit`, and an early failure may leave later fields unset or null. Check each field you use instead of inferring its availability from `status` alone.

A successful draft edit can return `published: true`, `verified: false` and `status: 'success'` when the verification read is inconclusive. `published` records the edit, not confirmed publication, so do not treat it alone as confirmation.

### `validateRelease(options)`

Validate that a release can proceed.

**Parameters:**

```javascript
{
  repoRoot: string,          // Default: process.cwd()
  componentPath?: string,    // Explicit WordPress component file or directory
  expectedVersion?: string,  // Phase 2 readiness: every detected field must equal it
}
```

**Returns:**

```javascript
{
  isValid: boolean,
  errors: string[],           // Issues preventing release
  warnings: string[],         // Non-blocking warnings
  repo: {
    type: string,             // 'control-plane' | 'plugin' | 'theme'
    root: string,
    versionFiles: string[],
    mainFile: string | null,
  },
  versions: {
    VERSION: { path: string, current: string },
    packageJson: { path: string, current: string },
    plugin: { path: string, current: string },     // plugins only
    theme: { path: string, current: string },      // themes only
    readme: { path: string, current: string },     // if present
  },
}
```

## Modules

### `repoDetector.cjs`

Detects repository type and structure.

**Key functions:**

- `detectRepoType(repoRoot)` — Detect repo type
- `isValidRepoStructure(repoConfig)` — Validate structure
- `getVersionFiles(repoConfig)` — List version files
- `getMainFile(repoConfig)` — Get plugin/theme file

### `versionManager.cjs`

Manages version files: detecting, validating, and bumping.

**Key functions:**

- `detectAllVersionFiles(repoConfig)` — Find all version files
- `validateVersionConsistency(versionMap)` — Check versions match
- `bumpVersion(current, scope)` — Calculate new version
- `applyVersionBump(versionMap, newVersion)` — Update all files
- `getCurrentVersion(versionMap)` — Get current version

### `gitOps.cjs`

Git operations: branches, commits, tags, pushes.

**Key functions:**

- `createBranch(branchName)` — Create branch
- `commitChanges(message, options)` — Commit changes
- `createTag(tagName, message, workDir, target)` — Create an annotated tag at `target` (default `HEAD`)
- `pushTag(tagName, remote, workDir)` — Push one tag; throws with the git error
- `fetchBranch(branch, remote, workDir)` — Update the remote-tracking ref
- `revParse(ref, workDir)` — Resolve a ref to a commit SHA
- `remoteTagExists(tagName, remote, workDir)` — Check a tag on the remote
- `push(branch, remote)` — Push to remote; throws with the git error on failure
- `getLatestTag()` — Get latest tag

### `githubOps.cjs`

GitHub API operations: PRs, releases.

**Key functions:**

- `resolveBaseBranch({ base, cwd })` — PR base: explicit `base`, else the repo's default branch from GitHub; throws if neither is available (no hard-coded fallback)
- `createPullRequest(options, { cwd })` — Create PR; throws with the underlying reason on failure
- `mergePullRequest(prNumber, { method, deleteAfter, cwd })` — Merge PR; defaults to a merge commit and keeps the branch, and refuses to delete `develop`, `main` or `master`
- `getPullRequestState(prNumber, { cwd })` — PR state, merged commit, head and CI rollup; throws on failure
- `findOpenPullRequest({ base, head, cwd })` — Find open PRs
- `createGitHubRelease(options, { cwd })` — Create release; throws with GitHub's reason (including a body over 125,000 characters)
- `getRelease(tag, { cwd })` — Release for a tag, or null
- `getGitHubUser()` — Get authenticated user

### `releaseNotes.cjs`

Compiles and condenses release notes.

**Key functions:**

- `extractChangelogSection(changelog, version)` — One version's Keep a Changelog section
- `buildCompareLink({ repo, previousTag, tag })` — Compare URL
- `condenseReleaseNotes(body, options)` — Headings and item titles. A full-changelog link is added only when `options.fullChangelogUrl` (or a link already in `body`) supplies it; `options.compareLink` adds the compare line.
- `compileReleaseNotes(options)` — Section plus compare link, condensed when over GitHub's limit

## Testing

### Run All Tests

```bash
npm test
```

### Run Unit Tests Only

```bash
npm run test:unit
```

### Run Integration Tests

Phase 2 (merge, tag and release) runs against real git repositories, a bare remote and a stub `gh`:

```bash
node --test includes/tests/releasePhase2.test.cjs includes/tests/rebaseEvidence.test.cjs \
  includes/tests/git3060Reproduction.test.cjs includes/tests/helpersSafety.test.cjs \
  includes/tests/remoteParsing.test.cjs
# or: npm run test:integration
```

**Test coverage:**

- Repo type detection and version management
- Release workflow regressions with real git repositories and a stub `gh`
- Release notes compilation and condensing
- Phase 2 readiness, drift, tag and dry-run decisions

## Requirements

### System

- Node.js 18.8+ (the test suite uses `before` from `node:test`)
- Git 2.30+
- GitHub CLI (`gh`) for GitHub operations
- A POSIX shell for the integration tests (they run a `#!/bin/sh` stub; on Windows use WSL)

### Authentication

```bash
# GitHub authentication (required for PR/release creation)
gh auth login

# Verify authentication
gh auth status
```

Phase 2 reads branch protection and merge-queue settings before promoting. A
fine-grained token therefore needs Administration: read on the repository; a
read that fails stops the promotion (it is never taken as "no queue").

It also refuses, before merging anything, when the production branch requires linear
history (a ruleset or classic protection), because that rejects the merge commit the
promotion needs. An unreadable classic-protection answer does not block the release.

**When the production branch requires linear history**

Phase 2 stops with a message and changes nothing. The promotion is a merge commit by
design, so the repository owner decides how to proceed:

1. Relax the linear-history rule on the production branch for the release (ruleset or
   branch protection), then re-run Phase 2.
2. Or have someone with bypass permission on that rule merge the promotion PR with a merge
   commit (the rule rejects merge commits from everyone else), then re-run Phase 2 with
   `productionPrNumber` so it tags and publishes the merged result. Before merging, confirm
   the promotion PR head is still the revision Phase 2 validated; if `develop` advanced,
   re-run Phase 2 on the new revision first, or the retry can refuse to tag after the
   production branch has already changed.

The agent never switches to squash or rebase to get past the rule, and never changes a
branch rule itself.

**Repository identity**

Phase 2 binds the GitHub CLI to the repository of the release remote (or origin when the
release remote is a local mirror) by setting `GH_REPO` and `GH_HOST` for the run, and
restores them afterwards. An explicit `GH_REPO` that names a different repository or host
is refused before any call is made.

## Examples

### Example 1: Patch Release (Bug Fix)

```javascript
const result = await releaseWorkflow({
  scope: 'patch',
  message: 'Fix: Critical security update',
  repoRoot: '/path/to/plugin',
});

console.log(`Released v${result.newVersion}`);
console.log(`PR: ${result.prDevelop.url}`);
```

### Example 2: Minor Release (New Feature)

```javascript
const result = await releaseWorkflow({
  scope: 'minor',
  message: 'Add: New admin features',
  repoRoot: '/path/to/theme',
});

if (result.status === 'success') {
  console.log(`v${result.currentVersion} → v${result.newVersion}`);
}
```

### Example 3: Validate Before Release

```javascript
const validation = await validateRelease();

if (validation.isValid) {
  const release = await releaseWorkflow({
    scope: 'patch',
  });
} else {
  console.error('Validation failed:', validation.errors);
}
```

## Error Handling

`releaseWorkflow()` and `releasePhase2()` report failure in their result; the GitHub helpers (`createPullRequest()`, `mergePullRequest()`, `getPullRequestState()`, `createGitHubRelease()`, `getRelease()`, `resolveBaseBranch()`) throw instead, so call them directly inside a try/catch. Phase 2 puts the real helper message in `result.message` instead of swallowing it. Check the agent result `status` field:

```javascript
const result = await releaseWorkflow({ scope: 'patch' });

if (result.status === 'failed') {
  console.error(result.message);
  console.error(result.steps); // See which step failed
}
```

## Troubleshooting

### "Unable to detect repository type"

Ensure your repo has the required version files:

- Control-plane: `.github/` directory (`VERSION` and `package.json` are optional)
- Plugin: `{plugin}.php` with a `Plugin Name` header (a `VERSION` file is optional)
- Theme: `style.css` with a `Theme Name` header (a `VERSION` file is optional)

### "Version check failed"

Every declared version field must hold the same valid SemVer (`MAJOR.MINOR.PATCH`); a `readme.txt` Stable tag that is not a version (such as `trunk`) is a failure, not a skipped file. The message names each file, the value found and the expected format, for example `package.json: "1.0" is not valid SemVer` or `package.json: no version found`. Fix the named file, or run `validateRelease()` to list all of them.

### "Refusing to release from the base branch"

Create a release branch first. The agent resolves the PR base (`baseBranch` option, else the repository's default branch) and stops before changing or committing anything if you are on it. A dry run returns before this check, so it can report success on the base branch.

### "Working tree has uncommitted changes"

Commit or stash uncommitted changes before running `releaseWorkflow()`.

### "Phase 2 refused: ..."

`releasePhase2()` stops unless the Phase 1 PR is merged, every CI check on the release head is green and `VERSION` matches the version being released. Fix the named condition (merge the PR, wait for or fix CI, correct `VERSION`) and run it again.

### "main has N commit(s) that develop does not"

Production drifted from integration. Follow the resolution Phase 2 prints, which uses your configured remote and branch names (`git merge <remote>/<productionBranch>`). Resolve any conflicts, then bring the merge into the integration branch: push it directly when the branch allows it, or (when it requires pull requests) push it to a sync branch and open a PR into the integration branch, merged with a merge commit. Run Phase 2 again. Do not tag or release until both branches agree.

If the production merge already completed and only the tag push failed, retry with the completed `productionPrNumber` instead of merging production back first: Phase 2 recognises the verified promotion and resumes tagging and publication. If another commit has landed on production since, the retry stops instead: reconcile the existing tag with the production drift manually.

### "Tag vX.Y.Z already exists at ...; refusing to move it"

The tag names a different commit than the production merge commit. Phase 2 never moves a tag. If the tag is wrong, delete it deliberately (`git tag -d vX.Y.Z`, `git push <remote> --delete refs/tags/vX.Y.Z` with your configured remote, `origin` by default), then re-run. Check the GitHub release first: if it is published, deleting its tag does not unblock the retry (Phase 2 refuses to recreate the tag of a published release), so stop and reconcile the original tag and release manually.

### "Release notes are ... characters; GitHub accepts at most 125000"

`releasePhase2()` condenses notes automatically and reports that it did. A direct `createGitHubRelease()` call still has to fit; shorten the changelog section or pass condensed notes.

### "Not authenticated with GitHub"

Run `gh auth login` to authenticate with GitHub CLI.

## Related Files

- [PHASE_5_IMPLEMENTATION_PLAN.md](../../.github/projects/active/release-process-redesign-2026-08-05/PHASE_5_IMPLEMENTATION_PLAN.md) — Phase 5 specification
- [agents/changelog-agent/README.md](../changelog-agent/README.md) — Changelog agent (Phase 5)

---

---

_Maintained by the 🤖 LightSpeedWP Automation Team_

## Contributing

Please see [CONTRIBUTING.md](CONTRIBUTING.md) for details.

_Have questions? Ping us on GitHub! 🐙 Made with 💚 by LightSpeedWP_
