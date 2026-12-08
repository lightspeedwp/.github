---
file_type: readme
title: Release Agent
description: Portable agent for multi-repository version management and release automation
version: "1.0.0"
last_updated: "2026-08-20"
owners:
  - Ash Shaw
tags:
  - agent
  - release
  - version-management
  - portable
---

# Release Agent

Portable, production-grade agent for managing releases across multiple repository types (control plane, WordPress plugins, WordPress themes).

## Overview

The Release Agent automates the release preparation workflow (Phase 1):

1. **Detect** repository type (control-plane, plugin, or theme)
2. **Validate** version consistency across all version files
3. **Bump** versions (major/minor/patch) across all files
4. **Commit** version changes with proper messaging
5. **Push** the version-bump commit to origin, then **Create PR** against `baseBranch` or the repository's default branch (no hard-coded `develop`)

**Phase 2 (planned):** Create PR to main, tag, and GitHub release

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

Supports:

- Control-plane repositories (`.github` with VERSION + package.json)
- WordPress plugins (plugin header required; `readme.txt` and `VERSION` optional)
- WordPress themes (`style.css` header required; `VERSION` and `readme.txt` optional)

## Architecture

```
agents/release/
├── release.agent.js          # Main orchestrator (ESM)
├── package.json
├── README.md
└── includes/
    ├── repoDetector.cjs      # Repo type detection
    ├── versionManager.cjs    # Version file handling
    ├── gitOps.cjs            # Git operations
    ├── githubOps.cjs         # GitHub API
    └── tests/
        ├── repoDetector.test.cjs
        ├── versionManager.test.cjs
        └── integration.test.cjs
```

## Usage

### Basic Release (Patch Version)

```javascript
const { releaseWorkflow } = require('./release.agent.js');

const result = await releaseWorkflow({
  scope: 'patch',  // 'patch', 'minor', or 'major'
  message: 'Bug fixes and improvements',
  repoRoot: process.cwd(),
});

console.log(result);
// {
//   currentVersion: '1.2.3',
//   newVersion: '1.2.4',
//   prDevelop: { number: 42, url: '...' },
//   status: 'success',
//   message: 'Release v1.2.4 ready...'
// }
```

### Dry Run (No Side Effects)

```javascript
const result = await releaseWorkflow({
  scope: 'minor',
  dryRun: true,  // No commits or PRs created
});
```

### Validate Before Release

```javascript
const { validateRelease } = require('./release.agent.js');

const validation = await validateRelease({
  repoRoot: process.cwd(),
});

if (!validation.isValid) {
  console.error('Release validation failed:', validation.errors);
}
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

**Optional files:**

- `VERSION` — Plain text version file (kept in step when present)
- `readme.txt` — Plugin readme with "Stable tag: X.Y.Z"
- `package.json` — npm package manifest

**Example:**

```
my-plugin/
├── VERSION                    # "2.0.0"
├── my-plugin.php
│   ├── Plugin Name: My Plugin
│   └── Version: 2.0.0
├── readme.txt                 # Stable tag: 2.0.0
└── package.json
```

### WordPress Theme

**Required files:**

- `style.css` — CSS file with theme header (`Theme Name`, `Version`)

**Optional files:**

- `VERSION` — Plain text version file (kept in step when present)
- `readme.txt` — bumped only when it has a valid `Stable tag`
- `package.json` — npm package manifest

**Example:**

```
my-theme/
├── VERSION       # "3.0.0"
├── style.css
│   ├── Theme Name: My Theme
│   └── Version: 3.0.0
└── package.json
```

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
  prMain: {                          // After develop merges
    number: number,
    url: string,
  },
  tag: string,                       // e.g. "v1.2.4"
  release: {
    id: string,
    url: string,
  },
  status: 'success' | 'partial' | 'failed',
  message: string,
  steps: [
    { step: string, status: 'complete' | 'in-progress' | 'failed' },
    ...
  ],
}
```

### `validateRelease(options)`

Validate that a release can proceed.

**Parameters:**

```javascript
{
  repoRoot: string,  // Default: process.cwd()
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
- `createTag(tagName, message)` — Create tag
- `push(branch, remote)` — Push to remote
- `getLatestTag()` — Get latest tag

### `githubOps.cjs`

GitHub API operations: PRs, releases.

**Key functions:**

- `resolveBaseBranch({ base, cwd })` — PR base: explicit `base`, else the repo's default branch from GitHub; throws if neither is available (no hard-coded fallback)
- `createPullRequest(options)` — Create PR; throws with the underlying reason on failure
- `mergePullRequest(prNumber)` — Merge PR
- `createGitHubRelease(options)` — Create release
- `getGitHubUser()` — Get authenticated user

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

```bash
npm run test:integration
```

**Test coverage:**

- 18 tests for repo type detection
- 24 tests for version management
- Integration tests for multi-repo scenarios

All tests passing: ✓ 42/42

## Requirements

### System

- Node.js 18+
- Git 2.30+
- GitHub CLI (`gh`) for GitHub operations

### Authentication

```bash
# GitHub authentication (required for PR/release creation)
gh auth login

# Verify authentication
gh auth status
```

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

`releaseWorkflow()` reports failure in its result; the GitHub helpers (`createPullRequest()`, `resolveBaseBranch()`) throw instead, so call them directly inside a try/catch. Check the agent result `status` field:

```javascript
const result = await releaseWorkflow({ scope: 'patch' });

if (result.status === 'failed') {
  console.error(result.message);
  console.error(result.steps);  // See which step failed
}
```

## Troubleshooting

### "Unable to detect repository type"

Ensure your repo has the required version files:

- Control-plane: `VERSION` + `.github/` directory
- Plugin: `{plugin}.php` with a `Plugin Name` header (a `VERSION` file is optional)
- Theme: `style.css` with a `Theme Name` header (a `VERSION` file is optional)

### "Version check failed"

Every version file must hold the same valid SemVer (`MAJOR.MINOR.PATCH`); a `readme.txt` Stable tag that is not a version (such as `trunk`) is ignored rather than treated as a version file. The message names each file, the value found and the expected format, for example `package.json: "1.0" is not valid SemVer` or `package.json: no version found`. Fix the named file, or run `validateRelease()` to list all of them.

### "Refusing to release from the base branch"

Create a release branch first. The agent resolves the PR base (`baseBranch` option, else the repository's default branch) and stops before changing or committing anything if you are on it. A dry run returns before this check, so it can report success on the base branch.

### "Working tree has uncommitted changes"

Commit or stash uncommitted changes before running `releaseWorkflow()`.

### "Not authenticated with GitHub"

Run `gh auth login` to authenticate with GitHub CLI.

## Related Files

- [PHASE_5_IMPLEMENTATION_PLAN.md](../../.github/projects/active/release-process-redesign-2026-08-05/PHASE_5_IMPLEMENTATION_PLAN.md) — Phase 5 specification
- [agents/changelog-agent/README.md](../changelog-agent/README.md) — Changelog agent (Phase 5)

---

---

*Maintained by the 🤖 LightSpeedWP Automation Team*

## Contributing

Please see [CONTRIBUTING.md](CONTRIBUTING.md) for details.

*Have questions? Ping us on GitHub! 🐙 Made with 💚 by LightSpeedWP*
