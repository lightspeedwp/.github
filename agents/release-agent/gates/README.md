---
file_type: 'documentation'
title: 'Release Safety Gates'
description: 'Phase 5A Release Agent — target-driven safety gates validation system for secure, auditable release orchestration'
version: '1.0.0'
last_updated: '2026-12-22'
owners:
  - Ash Shaw
tags:
  - release
  - safety-gates
  - validation
  - authorization
  - quality-assurance
---

# Release Safety Gates

**Phase 5A Release Agent** implements a **target-driven safety gates system** that validates release safety before calling Phase 4 release scripts. Each gate is independent, can fail fast, and provides clear error messages.

## Overview

The safety gates system ensures that every release:

- ✅ Has valid changelog documentation
- ✅ Has consistent version numbers
- ✅ Is authorised by the target's CODEOWNERS
- ✅ Contains no secrets or integrity issues
- ✅ Follows approval tier requirements
- ℹ️ Reports an agentic reasoning score (information only)

**Key Principle:** Gates AUGMENT Phase 4 scripts without changing them. A gate that cannot run blocks the release; there is no fallback.

## The safety gates

### GATE 1: Pre-flight Checks ✅

**Purpose:** Validate basic repository state before release

**Checks:**

- ✅ On correct branch (develop for patch/minor, main for release)
- ✅ No uncommitted changes in working tree
- ✅ VERSION file exists and is readable
- ✅ CHANGELOG.md exists and is readable
- ✅ Git history is clean and reachable

**Failure Impact:** ❌ HARD FAIL — Release blocked immediately

**Example Error:**

```
❌ GATE 1 FAILED: Uncommitted changes detected
   Files: src/index.js, CHANGELOG.md
   Fix: Commit or stash changes before releasing
```

---

### Gate 2: Agentic reasoning score ℹ️

**Purpose:** Information-only evaluation of release readiness. The score is reported and never used as a pass or fail input.

**Evaluates:**

- ✅ Release scope makes sense (patch/minor/major logic correct)
- ✅ Changelog entries justify the version bump
- ✅ Version numbers follow semantic versioning
- ✅ Release message is clear and professional
- ✅ No conflicting change types (e.g., security + minor)

**Threshold:** None. The configured threshold is printed for context only.

**Behaviour:** The score is recorded in the results with status `not-applicable`. It never blocks a release.

**Example Feedback:**

```
⚠️ GATE 2 SCORE: 0.72 (ESCALATION REQUIRED)
   Issues:
   - Major version bump with only 3 changelog entries (expected 5+)
   - New dependencies added but security audit not referenced

   Fix: Add more changelog entries or clarify security review
```

---

### GATE 3: Version Consistency ✅

**Purpose:** Ensure all version files are synchronized

**Validates:**

- ✅ VERSION file contains valid semver (X.Y.Z)
- ✅ package.json version matches VERSION file
- ✅ Plugin header version matches (if applicable)
- ✅ Theme header version matches (if applicable)
- ✅ New version is higher than current version
- ✅ Version bump is logical (patch/minor/major)

**Version Files Checked:**

- `VERSION` (root)
- `package.json` (if exists)
- `{plugin-name}.php` header (for plugins)
- `style.css` header (for themes)
- `readme.txt` stable tag (if exists)

**Failure Impact:** ❌ HARD FAIL — Version mismatch prevents release

**Example Error:**

```
❌ GATE 3 FAILED: Version mismatch detected
   VERSION: 1.2.3
   package.json: 1.2.2

   Fix: Update package.json to match VERSION (1.2.3)
```

---

### GATE 4: Tag Uniqueness ✅

**Purpose:** Prevent duplicate release tags

**Validates:**

- ✅ No existing git tag for new version (e.g., v1.2.4)
- ✅ No remote branch with same version name
- ✅ Version not already released

**Tag Format:** `v{X.Y.Z}` (e.g., `v1.2.4`)

**Failure Impact:** ❌ HARD FAIL — Duplicate tag prevents release

**Example Error:**

```
❌ GATE 4 FAILED: Tag v1.2.4 already exists
   Git tag: v1.2.4 (2026-07-15)

   Fix: Increment version number and retry
        (e.g., 1.2.4 → 1.2.5)
```

---

### GATE 5: Authorization ✅

**Purpose:** Enforce release approval by the target's owners

**Validates:**

- ✅ The release actor is listed as an owner of the release surface in the target's
  `CODEOWNERS` (`.github/CODEOWNERS`, `CODEOWNERS` or `docs/CODEOWNERS`)

There is no built-in owner list. Owners of unrelated paths (for example a website
team) do not authorise a release: only owners whose pattern covers the release
surface (`VERSION`, `CHANGELOG.md`, the release workflow and gates) count, with the
last matching entry winning per path. Logins are compared case-insensitively. A
missing `CODEOWNERS`, or one with no entry covering the release surface, reports
`missing-evidence` and blocks the release. A team handle such as
`@lightspeedwp/maintainers` is listed but does not authorise an individual login
without a membership lookup. `GITHUB_ACTOR` is only authenticated when set by CI.

**Failure Impact:** ❌ HARD FAIL — Unauthorized users blocked

**Example Error:**

```
❌ GATE 5 FAILED: User not authorized for releases
   Actor: random-contributor
   Required: one of @ash, @lightspeed-bot from CODEOWNERS
```

---

### GATE 6: Integrity Filter ✅

**Purpose:** Detect and prevent secret/credential leakage

**Validates:**

- ✅ No API keys or tokens in the working tree being released
- ✅ No private keys or certificates
- ✅ No AWS/GCP credentials
- ✅ No hardcoded passwords
- ✅ No GitHub tokens (except intentional test fixtures)

**Tools Used:**

- Gitleaks (`gitleaks dir . --redact --no-banner`, bounded by a timeout;
  configuration: `gitleaksPath`, `gitleaksTimeout`)

**Failure Impact:** ❌ HARD FAIL — Secrets block release, and a missing
gitleaks binary blocks it too with status `missing` and detail `missing-tool`.
Exit code 1 means secrets were detected; any other non-zero exit (tool or
configuration error) is reported as `gitleaks could not complete`, never as a
clean pass. `detect` is no longer used: it is a deprecated alias that scans git
history instead of the tree being released.

**Example Error:**

```
❌ GATE 6 FAILED: Potential secrets detected
   File: .env.example (line 42)
   Pattern: AWS_SECRET_ACCESS_KEY=...

   Fix: Remove secrets, use environment variables instead
        or mark as false-positive in gitleaks config
```

---

### GATE 7: Approval Enforcement ✅

**Purpose:** Tiered approval requirements based on release scope

**Approval Tiers:**

| Scope     | Auto-Approve | Manual Approval     | Timeline  |
| --------- | ------------ | ------------------- | --------- |
| **Patch** | Yes          | Not needed          | < 5 min   |
| **Minor** | No           | 1 maintainer        | 10–30 min |
| **Major** | No           | 2 maintainers + ADR | 1–4 hours |

**Approval Methods:**

- PR comment: "approved" or "LGTM"
- PR review: Approve change
- Workflow input: `--approve` flag

**Failure Impact:** ⚠️ SOFT FAIL — Blocks auto-merge, awaits approval

**Example Workflow:**

```
🔄 GATE 7 IN PROGRESS: Awaiting approval for minor release

Release: v1.3.0 (minor version bump)
Required: 1 maintainer approval
Current: 0/1 approved

Action: Post comment "approved" to proceed
```

---

### Gate 8: Required checks ✅

**Purpose:** Make sure the target names the CI checks a release must satisfy

**Reads:**

- `INPUT_REQUIRED_CHECKS` (comma-separated check names)
- A `Required checks:` line in the target's `AGENTS.md` or `CLAUDE.md`
- Reported check runs when the caller supplies them (`reportedChecks`)

**Behaviour:**

- No check named anywhere: status `missing`, detail `missing-check`, release blocked.
- Each named check is listed as `passed`, `failed`, `skipped` or `missing` from the
  reported check runs; with no run data it is `unverified` and blocks (fail closed).
- Several runs can share a name (matrix jobs, re-runs): every conclusion is kept,
  so a success cannot mask a failure.
- A failed, missing or unverified required check blocks the release.

**Failure Impact:** ❌ HARD FAIL

---

## Gate Flow Diagram

```mermaid
flowchart TD
  accTitle: Gate Flow Diagram
  accDescr: Flowchart diagram showing gate flow diagram
    A["Release triggered<br/>on develop branch"] --> B["GATE 1<br/>Pre-flight Checks"]
    B -->|"PASS"| D["GATE 3<br/>Version Consistency"]
    B -->|"FAIL"| Z1["❌ RELEASE BLOCKED"]

    D -->|"PASS"| F["GATE 4<br/>Tag Uniqueness"]
    D -->|"FAIL"| Z2["❌ RELEASE BLOCKED"]

    F -->|"PASS"| G["GATE 5<br/>Authorization"]
    F -->|"FAIL"| Z3["❌ RELEASE BLOCKED"]

    G -->|"PASS"| H["GATE 6<br/>Integrity Filter"]
    G -->|"FAIL"| Z4["❌ RELEASE BLOCKED"]

    H -->|"PASS"| H8["GATE 8<br/>Required Checks"]
    H -->|"FAIL"| Z5["❌ RELEASE BLOCKED"]

    H8 -->|"PASS"| I["GATE 7<br/>Approval"]
    H8 -->|"FAIL"| Z8["❌ RELEASE BLOCKED"]

    I -->|"Approved"| J["✅ All Gates Passed<br/>Call Phase 4"]
    I -->|"Pending"| K["⏳ Awaiting Approval"]

    K -->|"Approved"| J
    K -->|"Timeout"| Z7["❌ RELEASE TIMEOUT"]

    J --> L["Phase 4 Release Agent<br/>Version → Tag → Release"]

    style B fill:#1b5e20,color:#fff
    style D fill:#1b5e20,color:#fff
    style F fill:#1b5e20,color:#fff
    style G fill:#1b5e20,color:#fff
    style H fill:#1b5e20,color:#fff
    style H8 fill:#1b5e20,color:#fff
    style I fill:#1b5e20,color:#fff
    style J fill:#2e7d32,color:#fff
    style Z1 fill:#b71c1c,color:#fff
    style Z2 fill:#b71c1c,color:#fff
    style Z3 fill:#b71c1c,color:#fff
    style Z4 fill:#b71c1c,color:#fff
    style Z5 fill:#b71c1c,color:#fff
    style Z8 fill:#b71c1c,color:#fff
    style Z7 fill:#b71c1c,color:#fff
```

---

## Implementation Files

### Core Module

**File:** `agents/release-agent/gates/release-gates.cjs`

**Key Class:** `ReleaseGates`

```javascript
class ReleaseGates {
  constructor(options = {})
  nextVersion()                     // Version being released (VERSION + scope)
  releaseBranchName(version)        // release/vX.Y.Z
  releaseTagName(version)           // vX.Y.Z
  runAllGates()                     // Run the gates in order
  gate1Preflight()                  // Pre-flight checks
  gate2AgenticScore()               // Information only
  gate3VersionConsistency()         // Version file validation
  gate4TagUniqueness()              // Next tag duplicate detection
  gate5Authorization()              // CODEOWNERS authorization
  gate6IntegrityFilter()            // Secret detection, fail closed
  gate7ApprovalEnforcement()        // Approval tier enforcement
  gate8RequiredChecks()             // Required CI checks are named
  readCodeowners()                  // Owners from CODEOWNERS
  readRequiredChecks()              // Check names from env and instructions
  summary()                         // Every gate with its status
  saveAuditLog()                    // Persistent audit trail
}
```

### Wrapper Script

**File:** `scripts/workflows/release/run-release-with-gates.cjs` (140 LOC)

Wraps Phase 4 release agent with safety gates:

1. Initialize gates
2. Run all gates
3. Save audit log
4. Call Phase 4 if all pass

---

## Configuration

### Gate Thresholds

```javascript
const config = {
  agenticScoreThreshold: 0.8, // Gate 2: printed, never a gate
  gitleaksPath: 'gitleaks', // Gate 6 binary
  gitleaksTimeout: 300000, // Gate 6 scan timeout (ms)
  reportedChecks: [], // Gate 8 check runs: [{ name, conclusion }]
  approvals: [], // Gate 7 approver logins
  requiredApprovals: { patch: 0, minor: 1, major: 2 }, // Gate 7
};
```

### Environment Variables

```bash
VERBOSE=true           # Enable debug logging
INPUT_SCOPE=patch      # Release scope (patch/minor/major)
INPUT_DRY_RUN=true     # Dry-run mode (no mutations)
INPUT_REQUIRED_CHECKS=Lint,Jest  # Gate 8 check names
INPUT_APPROVALS=reviewer1,reviewer2  # Gate 7 approver logins
GITHUB_ACTOR=ash       # Current user (authenticated only in CI)
```

---

## Testing

### Run Gate Tests

```bash
cd .github

# Run all gate tests
npx jest agents/release-agent/gates/__tests__/release-gates.test.js

# Run specific gate test
npx jest agents/release-agent/gates/__tests__/release-gates.test.js -t "GATE 1"
```

### Test Coverage

**File:** `agents/release-agent/gates/__tests__/release-gates.test.js`

- **Tests:** 92 passing (`npx jest agents/release-agent/gates/__tests__/release-gates.test.js`)
- **Coverage:** All gates tested, edge cases covered
- **Test Types:** Unit + integration tests

### Example Test

```javascript
test('Should not let a duplicate success mask a failure', () => {
  process.env.INPUT_REQUIRED_CHECKS = 'Lint';
  const gates = new ReleaseGates({
    reportedChecks: [
      { name: 'Lint', conclusion: 'SUCCESS' },
      { name: 'Lint', conclusion: 'FAILURE' },
    ],
  });
  gates.gate8RequiredChecks();
  expect(gates.results.gate8_required_checks.passed).toBe(false);
});
```

---

## Audit Logging

All releases are logged outside the repository, to
`${XDG_STATE_HOME:-~/.local/state}/lightspeedwp/release-agent/` (override with an
absolute `RELEASE_AGENT_LOG_DIR`), one JSON record per run:

```json
{
  "schemaVersion": 2,
  "timestamp": "2026-12-22T10:30:00Z",
  "repository": "lightspeedwp/.github",
  "actor": "ash",
  "scope": "patch",
  "dry_run": false,
  "target": { "version": "1.0.1", "branch": "release/v1.0.1", "tag": "v1.0.1" },
  "gates": {
    "gate1_preflight": { "passed": true, "status": "passed", "details": [...] }
  },
  "failedAt": null,
  "outcome": "SUCCESS"
}
```

`outcome` comes from one `evaluateOutcome()`: blocking gates only, advisory gates
never. `runAllGates()`, `getResults()` and the audit log therefore always agree.

**Retention:** records accumulate in the state directory; prune them as needed.

---

## Troubleshooting

### "GATE 1 FAILED: Uncommitted changes"

Commit or stash pending changes:

```bash
git add .
git commit -m "docs: Pre-release updates"
# or
git stash
```

### "GATE 2 Score too low"

Add more changelog entries or clarify release scope. Score considers:

- Changelog entry count vs. version bump
- Semantic versioning logic
- Change type consistency

### "GATE 3 Version mismatch"

Update all version files to match:

```bash
# Update to 1.2.4
echo "1.2.4" > VERSION
npm install  # Updates package.json
# Update plugin/theme headers manually if applicable
```

### "GATE 5 Not authorized"

Contact a maintainer to execute release, or request team membership.

### "GATE 6 Secrets detected"

Remove secrets from codebase:

```bash
# Find leaked secrets
git log -p --all -S 'AWS_SECRET' | less

# Remove from history
git filter-branch --force ...  # (careful operation)
```

Or mark as false-positive in `gitleaks.toml`:

```toml
[[rules.allowlist]]
regexes = ["test-key-.*"]
```

---

## Related Documentation

- [RELEASE_PROCESS.md](../../docs/RELEASE_PROCESS.md) — Complete release workflow
- [CHANGELOG_AUTOMATION.md](../../docs/CHANGELOG_AUTOMATION.md) — Changelog validation
- [AGENTIC_RELEASE_USER_GUIDE.md](../../docs/AGENTIC_RELEASE_USER_GUIDE.md) — User guide
- [AGENTIC_RELEASE_ADMIN_GUIDE.md](../../docs/AGENTIC_RELEASE_ADMIN_GUIDE.md) — Admin procedures
- [scripts/workflows/release/README.md](../workflows/release/README.md) — Phase 4 scripts

_Docs signed by 🤖 Copilot for LightSpeedWP – always fresh!_
