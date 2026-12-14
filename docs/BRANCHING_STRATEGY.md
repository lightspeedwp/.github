# Org-wide Git Branching Strategy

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

Keep `main` always deployable, reduce merge risk, and make PR automation predictable across all LightSpeedWP repositories. This policy aligns branch names with **Issue Types** and **Projects**, powers label and workflow automation, and enforces disciplined merge practices.

---

## 1. High-level Rules

- `main` is production-ready at all times.
- Optional `develop` branch for integration workflows.
- Short-lived branches; open PRs early and keep changes small.
- Squash merge ordinary pull requests to preserve linear history; the `develop` → `main`
  promotion and the `main` → `develop` sync use merge commits (see section 2); delete
  short-lived branches post-merge, and retain `main` and `develop` after promotions and
  syncs.
- Use branch prefixes that map cleanly to Issue Types and Project fields.

---

## 2. Branch Protection

Apply these GitHub protection rules to `main` (and `develop` if used):

- Require pull request before merging.
- Require approvals: 1 for most repos, 2 for critical repos.
- Require review from Code Owners (if using `CODEOWNERS`).
- Dismiss stale approvals when new commits are pushed.
- Require conversation resolution before merging.
- Require status checks to pass before merging (lint, tests, build).
- Require branches to be up to date before merging.
- Do not require linear history: the `develop` → `main` promotion and the `main` → `develop` sync use merge commits.
- Do not allow bypassing (include administrators).
- Optionally require signed commits.

Enable squash **and** merge commits (the repository setting `allow_merge_commit` must be
on): merge commits are required for the approved `develop` → `main` promotion and the
`main` → `develop` sync. Squash stays the default for ordinary pull requests; rebase
merges are optional.

---

## 3. Branch Naming

**Format:**
`{type}/{scope}-{short-title}`
Use lower-case, kebab-case, and keep it short.

### 3.1 Shared Core Prefixes

For all repos (client, product, infra, etc.), use:

- `feat/` — new capability/feature
- `fix/` — bug fix
- `hotfix/` — urgent production fix
- `release/` — release branches (e.g., `release/v1.6.0`)
- `refactor/` — internal restructure
- `chore/` — maintenance, housekeeping
- `task/` — scoped project or epic work
- `docs/` or `doc/` — documentation
- `test/` — testing only
- `perf/` — performance improvements
- `ci/` — CI/CD or workflow changes
- `build/` — build process changes
- `deps/` — dependency updates
- `security/` — security-related
- `revert/` — revert previous changes
- `research/` — research spikes
- `design/` — design changes
- `a11y/` — accessibility changes
- `ux/` — user experience
- `i18n/` — internationalization
- `ops/` — operations
- `audit/` — governance audits and compliance reviews
- `codex/` — codex, knowledge base, or reference documentation
- `aiops/` — AI-assisted operations and automation
- `automation/` — automation scripts and tooling
- `epic/` — epic completion or merge work

### 3.2 Product-specific Prefixes (optional)

- `proto/` — prototypes/experiments
- `ds/` — design system
- `api/` — API surface
- `schema/` — DB/schema changes
- `telemetry/` — analytics/metrics

### 3.3 Client-specific Prefixes (optional)

- `content/` — content edits, redirects, IA
- `seo/` — SEO, metadata, schema, sitemap, robots
- `config/` — site/plugin configuration
- `migrate/` — data/content migrations
- `qa/` — test harnesses, UAT scaffolding
- `uat/` — UAT-only changes or staging toggles

### 3.4 Pattern Explanation

The branch naming pattern is: `{type}/{scope}-{title}`

**Component 1: Type** (lowercase, no spaces or underscores)

- Indicates the **kind of work** being done
- Choose from the 38 allowed types (see Section 9.5)
- Separate from scope with a single forward slash `/`
- Example: `feat`, `fix`, `docs`, `refactor`

**Component 2: Scope & Title** (lowercase, hyphen-separated, no underscores or spaces)

- **Scope**: Describes **what the work affects**
- **Title**: Provides **context** or details about the change
- Separate words with hyphens: `user-auth-system` (not `user_auth_system`)
- Use 2-4 words for clarity and specificity
- Examples: `user-authentication-system`, `api-endpoint-response`, `payment-validation-error`

**Complete Examples:**

- ✅ `feat/user-registration-flow` — type: `feat`, scope: `user`, title: `registration-flow`
- ✅ `fix/infinite-loop-in-search` — type: `fix`, scope: `infinite-loop`, title: `in-search`
- ✅ `docs/installation-guide` — type: `docs`, scope: `installation`, title: `guide`

### 3.5 Scope & Title Naming Rules

When creating the scope and title portion of your branch name:

1. **Use lowercase** letters and numbers only
2. **Use hyphens** to separate words (kebab-case)
3. **Avoid underscores**, periods, dots, or any special characters
4. **Avoid spaces** entirely — use hyphens instead
5. **Be descriptive** — use 2-4 words minimum
6. **Be specific** — clearly describe what's being changed
7. **Use present tense** — `add-feature` not `added-feature`
8. **Be consistent** — follow repo conventions if established

**Good Examples:**

| ✅ Good | ❌ Avoid | Why Better |
|---------|---------|-----------|
| `user-authentication-system` | `auth` | More descriptive |
| `api-endpoint-response-format` | `api-fix` | Clearly states what's changed |
| `payment-validation-error-message` | `bug-fix` | Identifies specific area |
| `react-18-upgrade` | `upgrade` | Specifies which library |
| `sql-injection-vulnerability-fix` | `security-fix` | Identifies specific vulnerability |
| `add-dark-mode-theme-toggle` | `feature` | Specific feature name |

### 3.4 Examples

```text
feat/product-grid-quick-add
refactor/split-frontend-bundle
api/orders-bulk-cancel
schema/add-index-orders-created
telemetry/add-checkout-step-events
release/v1.6.0
hotfix/cart-csrf-check

fix/nl-postcode-validation
content/category-copy-refresh
config/feature-flags-cart
seo/add-faq-schema-on-product
release/go-live-2025-10-10
hotfix/ga4-purchase-duplicate
```

---

## 4. Branch Name Enforcement via CI

Use a single regex in a workflow to enforce naming discipline:

**Non-release branches:**

```regex
^(feat|fix|hotfix|refactor|chore|task|doc|docs|test|perf|ci|build|deps|security|revert|research|design|a11y|ux|i18n|ops|proto|ds|api|schema|telemetry|content|seo|config|migrate|qa|uat|audit|codex|aiops|automation|epic)/[a-z0-9]+(?:-[a-z0-9]+)*-[a-z0-9]+(?:-[a-z0-9]+)*$
```

**Release branches (semantic versioning):**

```regex
^release/v?\d+\.\d+\.\d+(-[a-z0-9]+)*$
```

**Release branches (standard format):**

```regex
^release/[a-z0-9]+(?:-[a-z0-9]+)*-[a-z0-9]+(?:-[a-z0-9]+)*$
```

**For exact patterns, see the authoritative validator:** `scripts/validation/validate-branch-name.cjs` (lines 66-78)

### 4.1 Forbidden Prefixes (AI Agent Governance)

The following prefixes are **strictly forbidden** for all branches to enforce proper governance of AI-assisted development:

- `claude/` — Reserved for governance audits only; blocks automated routing
- `copilot/` — GitHub Copilot-specific branches not permitted
- `openai/` — OpenAI-related work must use appropriate type prefixes

**Rationale:** Forbidden prefixes act as circuit-breakers for AI agents (Claude Code, GitHub Copilot). When detected, they trigger fallback routing to default PR templates and prevent type-based automation. This ensures:

- AI agents cannot bypass branch naming governance
- Explicit type prefixes drive proper automation routing
- Governance audits are tracked and auditable
- No silent acceptance of non-conforming branch names

**Enforcement:** CI will reject any branch matching `claude/`, `copilot/`, or `openai/` prefixes, even if followed by valid scope-title patterns.

Example workflow (`.github/workflows/validate-branch-name.yml`):

```yaml
name: Validate branch name
on:
  pull_request:
    types: [opened, reopened, synchronize, edited, ready_for_review]
jobs:
  check-branch:
    runs-on: ubuntu-latest
    steps:
      - name: Enforce {type}/{scope}-{short-title}
        env:
          # Expressions are data in the environment, never spliced into the
          # shell: a branch name can contain shell syntax.
          BRANCH: ${{ github.head_ref }}
          BASE: ${{ github.base_ref }}
          HEAD_REPO: ${{ github.event.pull_request.head.repo.full_name }}
          REPO: ${{ github.repository }}
        run: |
          # Allow dependabot/renovate
          if [[ "$BRANCH" =~ ^(dependabot|renovate)/ ]]; then exit 0; fi
          # Allow the develop -> main promotion PR (Phase 2, section 7) and the
          # main -> develop sync (section 2); same-repository heads only
          if [[ "$BRANCH" == "develop" && "$BASE" == "main" && "$HEAD_REPO" == "$REPO" ]]; then exit 0; fi
          if [[ "$BRANCH" == "main" && "$BASE" == "develop" && "$HEAD_REPO" == "$REPO" ]]; then exit 0; fi
          # Allow release branches with semantic versioning
          if [[ "$BRANCH" =~ ^release/v?[0-9]+\.[0-9]+\.[0-9]+ ]]; then exit 0; fi
          # Standard pattern: {type}/{scope}-{title}
          if [[ ! "$BRANCH" =~ ^(feat|fix|hotfix|release|refactor|chore|task|doc|docs|test|perf|ci|build|deps|security|revert|research|design|a11y|ux|i18n|ops|proto|ds|api|schema|telemetry|content|seo|config|migrate|qa|uat|audit|codex|aiops|automation|epic)/[a-z0-9]+(-[a-z0-9]+)*-[a-z0-9]+(-[a-z0-9]+)*$ ]]; then
            echo "❌ Branch '$BRANCH' must match the pattern: {type}/{scope}-{title}"
            echo "Example: feat/user-auth-login"
            exit 1
          fi
```

**Note:** the example above validates the branch NAME only. The PR template router
(`scripts/pr-template-router.js`) routes the `develop` → `main` promotion as
release maintenance, but a `main` → `develop` sync has no `{type}/` prefix. The
router rejects that branch name and the routing check fails, and applying the
template and labels by hand does not clear the failure. Open the sync from a typed
branch.

**[NEW]**

- For monorepos, ensure branch naming applies to each package/subproject, or use a consistent prefix (e.g. `feat/frontend-...`, `fix/api-...`).
- For forked repos, always clean up branches after merging upstream PRs, and avoid duplicating branch names across forks to prevent confusion.

### 4.3 Authoritative Branch and PR Template Matrix

`.github/branch-types.yml` is the canonical PR template map, and `.github/branch-labels.yml` supplies PR type defaults to `scripts/pr-template-router.js`. `.github/labeler.yml` owns branch-priority and file-derived area/lang labels for PRs targeting `develop`, not PR types. GitHub does not consume label or issue-type metadata from PR template frontmatter.

| Branch Type | PR Template | Default Type Label |
|---|---|---|
| `feat/` | `pr_feature.md` | type:feature |
| `task/` | `pr_task.md` | type:task |
| `proto/` | `pr_feature.md` | type:feature |
| `fix/` | `pr_bug.md` | type:bug |
| `hotfix/` | `pr_hotfix.md` | type:release |
| `revert/` | `pr_bug.md` | type:bug |
| `release/` | `pr_release.md` | type:release |
| `refactor/` | `pr_refactor.md` | type:refactor |
| `chore/` | `pr_chore.md` | type:chore |
| `docs/` | `pr_docs.md` | type:docs |
| `i18n/` | `pr_docs.md` | type:docs |
| `test/` | `pr_test.md` | type:test |
| `perf/` | `pr_feature.md` | type:feature |
| `ci/` | `pr_ci.md` | type:ci |
| `build/` | `pr_ci.md` | type:ci |
| `deps/` | `pr_dep_update.md` | type:dependency |
| `security/` | `pr_security.md` | type:security |
| `design/` | `pr_design.md` | type:design |
| `ds/` | `pr_design.md` | type:design |
| `a11y/` | `pr_a11y.md` | type:a11y |
| `ux/` | `pr_design.md` | type:design |
| `ops/` | `pr_ci.md` | type:ci |
| `audit/` | `pr_audit.md` | type:audit |
| `codex/` | `pr_aiops.md` | type:aiops |
| `research/` | `pr_feature.md` | type:feature |
| `api/` | `pr_feature.md` | type:feature |
| `schema/` | `pr_refactor.md` | type:refactor |
| `doc/` | `pr_docs.md` | type:docs |
| `content/` | `pr_docs.md` | type:docs |
| `seo/` | `pr_feature.md` | type:feature |
| `config/` | `pr_chore.md` | type:chore |
| `migrate/` | `pr_refactor.md` | type:refactor |
| `qa/` | `pr_test.md` | type:test |
| `uat/` | `pr_test.md` | type:test |
| `aiops/` | `pr_aiops.md` | type:aiops |
| `automation/` | `pr_aiops.md` | type:aiops |
| `telemetry/` | `pr_ci.md` | type:ci |
| `epic/` | `pr_epic.md` | type:epic |

`scripts/pr-template-router.js` uses the configured `fallback_template` (`pr_feature`) for unknown branch types. Branch validation rejects forbidden `claude/`, `copilot/` and `openai/` prefixes; a resolver comment does not replace the PR body or assign a PR type.

**Key Improvements**:

- For configured branch types, the router reads `branch-types.yml` for the PR template and `branch-labels.yml` for exactly one branch-derived `type:*` label; unknown types use the fallback template without an automatic type
- For PRs targeting `develop`, the labeler owns branch-derived priority defaults and file-derived area/lang labels; `hotfix/` and `security/` PRs targeting other bases must set `priority:critical` manually
- For PRs targeting `develop`, the labelling agent owns status and fallback priority defaults; it also owns issue-type resolution and one-hot reconciliation
- Maintainers may override labels per PR; reconciliation preserves exactly one type, status and priority
- **Fallback Logic**: Unknown branch types use the configured `pr_feature` fallback; forbidden `claude/`, `copilot/` and `openai/` prefixes are rejected by branch validation
- Template frontmatter documents metadata but does not apply labels or override the router's canonical type

---

## 5. Prefixes Drive Automation

### 5.1 Router, Labeler and Agent Automation

For configured branch types, the PR router maps branch prefixes to PR type labels for every base branch; unknown types use the fallback template without an automatic type. For PRs targeting `develop`, the file labeler maps branch prefixes to priority defaults and changed files to area/lang labels, and the labelling agent applies status and fallback priority defaults and reconciles one-hot families.

**Branch Type → Type Label Examples:**

```yaml
# .github/branch-labels.yml
branch_labels:
  fix:
    default_labels:
      - type:bug
  revert:
    default_labels:
      - type:bug

# .github/labeler.yml
priority:critical:
  - head-branch:
      - ^hotfix/.*
      - ^security/.*
```

**Status Automation:**

- For PRs targeting `develop`, all standard branch types (`feat/`, `fix/`, `docs/`, `chore/`, etc.) automatically receive `status:needs-review`
- For PRs targeting `develop`, the labeler maps **priority** based on branch type:
  - `hotfix/` and `security/` → `priority:critical`
  - `a11y/` → `priority:important`
- For other prefixes on `develop`-targeted PRs, the labelling agent supplies the `priority:normal` fallback; `hotfix/` and `security/` PRs targeting other bases require manual `priority:critical`

**Area/Component Mapping (by file path):**

- For PRs targeting `develop`, file changes trigger area labels automatically (e.g., changes to `tests/**/*.js` → `area:testing`)
- New area labels for testing frameworks:
  - `area:playwright` — Playwright E2E tests
  - `area:jest` — Jest unit tests
  - `area:phpunit` — PHPUnit tests
  - `area:pagespeed` — Performance monitoring and metrics

**[NEW]**

- For automation, use GitHub Actions to auto-assign reviewers based on branch type (e.g., `security/` → security lead, `a11y/` → accessibility lead).
- Sync project automation rules across all repos using `.github` repo templates and labeler rules.
- Monitor label application via the `labeling` workflow badge and audit logs.

### 5.2 PR Type and Project Type Mapping

PR branch prefixes select the template and exactly one canonical `type:*` label through the router. Native issue types and project fields remain separate semantic metadata; Linear classification is independent and must not be inferred from GitHub labels.

**Branch Type → PR Type Mappings:**

| Branch | PR Type | Purpose |
|--------|---------|---------|
| `feat/` | type:feature | Net-new capability or user-facing enhancement |
| `fix/` | type:bug | Defect or regression fix |
| `hotfix/` | type:release | Urgent production fix |
| `revert/` | type:bug | Revert a previous change |
| `refactor/` | type:refactor | Internal restructure, no behaviour change |
| `chore/` | type:chore | Maintenance, hygiene, no user impact |
| `task/` | type:task | Scoped unit of work |
| `ci/` | type:ci | CI/CD workflows and GitHub Actions |
| `build/` | type:ci | Build system, bundling and package changes |
| `test/` | type:test | Testing infrastructure and test harnesses |
| `design/` | type:design | Design system, UI components and visual work |
| `a11y/` | type:a11y | WCAG compliance and accessible patterns |
| `security/` | type:security | Security vulnerabilities and exploit fixes |
| `docs/` | type:docs | User-facing docs, guides and reference |
| `audit/` | type:audit | Compliance audits, code reviews and governance |
| `aiops/` | type:aiops | AI-assisted operations and automation |
| `automation/` | type:aiops | Automation scripting and tooling |
| `perf/` | type:feature | Performance enhancements under the canonical branch mapping |
| `research/` | type:feature | Investigation and prototyping under the canonical branch mapping |
| `release/` | type:release | Release branches and versioning |

**Principle:**

- **Labels** remain **routing signals** (status, priority, area/component and type) that drive GitHub automation
- **Native Issue Types** and **Project Types** carry semantic meaning and are not label aliases
- **Branch prefixes** decide PR template and PR type through the canonical router configuration
- **Issue fallback** is `type:task` only when no native issue type or content signal exists; PRs never receive an agent-added fallback type
- **Linear** keeps its own classification policy and exactly one primary type; do not copy GitHub labels or linked issue classifications

### 5.3 Branch-Type Review Context

CodeRabbit applies context-aware review guidance based on branch type to ensure feedback is specifically relevant to the work being done. This section documents the primary review focus areas and critical checks for each branch type.

#### Top-Priority Branch Types (High-Frequency, All Repositories)

##### `feat/` — New Features

**Review Focus Areas**:

- **Feature Completeness & Correctness**: Does the implementation fully address the specified requirements? Are acceptance criteria met? Is the feature functionally correct?
- **API & Design Quality**: Is the API/interface design intuitive and maintainable? Does it follow established patterns? Are backward compatibility implications considered?
- **Accessibility & User Experience**: Does the feature meet WCAG 2.2 AA standards? Is keyboard navigation supported? Is the UX clear and intuitive?
- **Test Coverage**: Are there tests covering happy path, edge cases, and error conditions? Is coverage adequate (≥80%)?

**Critical Checks**:

- ✓ Acceptance criteria documented and met
- ✓ No breaking changes OR breaking changes clearly documented
- ✓ Accessibility (WCAG 2.2 AA) verified
- ✓ Tests added (unit, integration, or e2e as appropriate)
- ✓ Documentation updated (if user-facing)
- ✓ Changelog entry added (if user-facing)

**Scope**: Applies to all repositories (WordPress plugins, Node.js, Python, infrastructure-as-code)

---

##### `fix/` — Bug Fixes

**Review Focus Areas**:

- **Root Cause Analysis**: Does the fix address the root cause or just the symptom? Is the fix sustainable?
- **Regression Prevention**: Are there tests preventing this bug from reoccurring? Are related areas checked for similar issues?
- **Edge Cases**: Are boundary conditions and edge cases considered? Could the fix introduce new bugs?
- **Code Quality**: Is the fix minimal and focused? Does it avoid unnecessary refactoring?

**Critical Checks**:

- ✓ Root cause documented in PR description
- ✓ Fix verified against original reproduction steps
- ✓ Regression test added (prevents bug recurrence)
- ✓ Related edge cases considered and tested
- ✓ Existing tests still passing
- ✓ Changelog entry added

**Scope**: Applies to all repositories

---

##### `security/` — Security Vulnerabilities

**Review Focus Areas**:

- **Vulnerability Severity & Impact**: Is the vulnerability properly classified (critical/high/medium/low)? Are impact implications documented?
- **Fix Efficacy**: Does the fix fully prevent exploitation? Are there bypasses or edge cases?
- **Security Debt**: Does the fix introduce new security concerns? Are there related vulnerabilities?
- **Disclosure & Communication**: Is the fix handled responsibly? Are security review processes followed?

**Critical Checks**:

- ✓ Vulnerability severity assessed (critical/high/medium/low)
- ✓ Fix prevents confirmed exploitation path
- ✓ Security review completed (security team approval)
- ✓ No new security warnings introduced
- ✓ Changelog marked `[SECURITY]`
- ✓ PR marked `priority:critical`
- ✓ All related test cases pass

**Scope**: Applies to all repositories; follows responsible disclosure process

---

##### `perf/` — Performance Improvements

**Review Focus Areas**:

- **Benchmarking & Metrics**: Are performance improvements measured and documented? Are baseline metrics established?
- **Scalability & Trade-offs**: Does the improvement scale? Are trade-offs (memory, complexity, maintainability) documented?
- **Regression Testing**: Are there tests ensuring performance improvements don't regress? Does it avoid regressions in other areas?
- **Relevance**: Does the improvement address a real performance bottleneck? Are priorities aligned?

**Critical Checks**:

- ✓ Performance metrics measured (before/after)
- ✓ Improvement meets stated goal
- ✓ No regression in other metrics
- ✓ Load testing completed (if applicable)
- ✓ Memory/resource usage assessed
- ✓ Caching strategy documented (if applicable)
- ✓ Tests added for performance regressions

**Scope**: Applies to all repositories; particularly critical for user-facing features, APIs, and infrastructure

---

##### `a11y/` — Accessibility Improvements

**Review Focus Areas**:

- **WCAG 2.2 AA Compliance**: Do all changes meet WCAG 2.2 AA standards? Are colour contrast ratios sufficient (4.5:1 for text)?
- **Keyboard Navigation**: Is the change fully navigable via keyboard? Are focus indicators visible?
- **Screen Reader Support**: Is semantic HTML used? Are aria attributes appropriate?
- **Testing & Validation**: Are accessibility changes tested (keyboard, screen reader, colour contrast tools)?

**Critical Checks**:

- ✓ Changes comply with WCAG 2.2 AA standards
- ✓ Keyboard navigation tested and working
- ✓ Screen reader compatibility verified
- ✓ Colour contrast meets AA standards (4.5:1 text, 3:1 graphics)
- ✓ Focus indicators visible and accessible
- ✓ Alt text added for all images
- ✓ Semantic HTML used
- ✓ Tests added for accessibility features

**Scope**: Applies to all user-facing repositories; all public-facing changes must maintain accessibility standards

---

##### `docs/` or `doc/` — Documentation Updates

**Review Focus Areas**:

- **Content Accuracy & Completeness**: Is the information accurate and current? Does it cover all necessary aspects?
- **Structure & Navigation**: Is the documentation well-organised? Are headings and links clear and logical?
- **Audience Appropriateness**: Is the content written for the intended audience (developers, end-users, maintainers)?
- **Technical Validity**: Do code examples run correctly? Are commands and configurations tested?

**Critical Checks**:

- ✓ Content is accurate and complete
- ✓ Links are valid (internal and external)
- ✓ Code examples run and produce expected output
- ✓ Spelling and grammar checked
- ✓ Markdown lints successfully
- ✓ Frontmatter is valid YAML (if applicable)
- ✓ No placeholder or TODO content
- ✓ Updated TOCs or indexes (if applicable)

**Scope**: Applies to all repositories; documentation is critical for user adoption and maintainability

---

##### `ci/` — CI/CD Pipeline Changes

**Review Focus Areas**:

- **Job Definition & Reliability**: Is the job configuration correct? Will it reliably detect failures?
- **Secret & Credential Handling**: Are secrets properly masked and protected? Are credentials never logged?
- **Status Check Enforcement**: Are required checks properly gated? Do they appropriately block merges?
- **Performance & Cost**: Does the job run efficiently? Are unnecessary steps avoided?

**Critical Checks**:

- ✓ Secrets properly managed (masked in logs, passed as env vars only)
- ✓ Required status checks enforced
- ✓ Job structure is clear and maintainable
- ✓ Timeouts set on long-running jobs
- ✓ Error messages are actionable
- ✓ Documentation explains job purpose and requirements
- ✓ Tested on actual branch (not just syntax validation)

**Scope**: Applies to all repositories; CI/CD impacts all developers

---

#### High-Priority Branch Types (Frequent, Most Repositories)

##### `hotfix/` — Urgent Production Fixes

**Review Focus Areas**:

- **Critical Impact Assessment**: Is this truly urgent/critical? Are implications fully understood?
- **Rollback Readiness**: Is a rollback plan documented? Can the change be reverted quickly?
- **Minimal Scope**: Is the fix minimal and focused? Are unnecessary changes avoided?

**Critical Checks**:

- ✓ Issue impact classified (critical/high)
- ✓ Fix verified to resolve the issue
- ✓ Rollback plan documented
- ✓ Security implications evaluated
- ✓ Changelog marked `[HOTFIX]`
- ✓ All related tests pass

**Scope**: Applies to production-deployed repositories; follows expedited merge process

---

##### `refactor/` — Code Refactoring

**Review Focus Areas**:

- **No Behaviour Change**: Are functional changes completely avoided? Does the refactoring preserve all existing behaviour?
- **Maintainability Improvement**: Does the refactoring improve code clarity, reduce complexity, or enhance structure?
- **Risk Assessment**: Are there risks of subtle behaviour changes? Are all test cases still passing?

**Critical Checks**:

- ✓ Refactoring scope clearly defined
- ✓ All existing tests pass (no changes to test logic)
- ✓ Risk assessment completed (low/medium/high)
- ✓ Breaking changes documented (if any)
- ✓ Performance impact assessed (if applicable)
- ✓ Code review approved
- ✓ No new warnings or technical debt introduced

**Scope**: Applies to all repositories; particularly important for maintainability

---

##### `task/` — Scoped Work / Epic Work

**Review Focus Areas**:

- **Epic/Project Scope Clarity**: Is the scope of work clearly defined? Are dependencies identified?
- **Breakdown Clarity**: Are subtasks well-defined and independently testable?
- **Integration Plan**: How does this integrate with related work? Are handoffs clear?

**Critical Checks**:

- ✓ Scope clearly defined
- ✓ Dependencies identified and documented
- ✓ Subtasks aligned with project breakdown
- ✓ Related PRs/issues referenced
- ✓ Integration plan documented
- ✓ Acceptance criteria clear

**Scope**: Applies to complex work spanning multiple PRs or repositories

---

##### `release/` — Release Branches

**Review Focus Areas**:

- **Version Correctness**: Is the version bump appropriate (major/minor/patch)? Does it follow semantic versioning?
- **Changelog Completeness**: Are all changes documented? Is the changelog accurate and user-facing?
- **Deployment Readiness**: Is the deployment checklist complete? Are all pre-release steps done?

**Critical Checks**:

- ✓ Version bump correct and follows semantic versioning
- ✓ Changelog updated with all user-facing changes
- ✓ Deployment checklist complete
- ✓ Release notes prepared
- ✓ All CI checks passing
- ✓ QA verification completed (if applicable)

**Scope**: Applies to released/distributed repositories (packages, plugins, applications)

---

##### `chore/` — Maintenance & Housekeeping

**Review Focus Areas**:

- **Dependency Updates**: Are dependencies correctly updated? Are there security implications?
- **Maintenance Safety**: Are there side effects from maintenance changes? Is the scope clear?
- **Automation Correctness**: Do automation/tooling changes work as expected?

**Critical Checks**:

- ✓ Dependencies correctly updated (version ranges, checksums)
- ✓ No unintended side effects
- ✓ Automation rules verified
- ✓ Documentation updated (if applicable)
- ✓ All tests passing

**Scope**: Applies to all repositories; can be fast-tracked if low-risk

---

##### `test/` — Test Infrastructure & Additions

**Review Focus Areas**:

- **Test Coverage & Quality**: Do tests cover important scenarios? Are tests well-isolated and independent?
- **Reproducibility**: Can tests be run reliably? Do they fail predictably on regressions?
- **Integration**: Do tests integrate with CI/CD? Are they fast enough for developer feedback?

**Critical Checks**:

- ✓ Test coverage increased (target ≥80%)
- ✓ All tests passing (unit, integration, e2e)
- ✓ Edge cases covered
- ✓ Error paths tested
- ✓ Mocks/fixtures documented
- ✓ CI/CD integration verified
- ✓ No flaky tests introduced

**Scope**: Applies to all repositories; test quality impacts maintainability and confidence

---

##### `design/` — Design System & UI Changes

**Review Focus Areas**:

- **Design System Consistency**: Are changes consistent with established design system? Are patterns reusable?
- **Accessibility**: Do design changes maintain accessibility standards? Is colour contrast sufficient?
- **Component Reusability**: Can components be reused across the organization? Are they flexible?

**Critical Checks**:

- ✓ Consistent with design system
- ✓ Reusable patterns used
- ✓ Accessibility standards met (WCAG 2.2 AA)
- ✓ Component documentation clear
- ✓ Design review completed
- ✓ No technical debt introduced

**Scope**: Applies to frontend/design-heavy repositories

---

#### Medium-Priority Branch Types (Varies by Repository)

##### `ops/` — Operations & Infrastructure

**Review Focus Areas**:

- **Infrastructure Safety**: Are infrastructure changes safe? Is rollback possible?
- **Deployment Readiness**: Is monitoring configured? Is communication clear?
- **Compliance & Security**: Do changes meet security/compliance requirements?

**Critical Checks**:

- ✓ Infrastructure changes documented
- ✓ Monitoring configured
- ✓ Rollback procedure documented
- ✓ Security review completed
- ✓ Impact assessment done

**Scope**: Applies to infrastructure, deployment, and DevOps repositories

---

##### `build/` — Build System Changes

**Review Focus Areas**:

- **Build Reliability**: Do changes improve build reliability? Will they break existing builds?
- **Performance**: Do changes improve build performance? Are unnecessary steps removed?
- **Portability**: Are changes portable across different environments and CI systems?

**Critical Checks**:

- ✓ Build tested locally and in CI
- ✓ No breaking changes to build process
- ✓ Performance implications assessed
- ✓ Documentation updated

**Scope**: Applies to repositories with custom build systems

---

##### `deps/` — Dependency Updates

**Review Focus Areas**:

- **Compatibility**: Are updated dependencies compatible with the codebase? Are breaking changes handled?
- **Security**: Are security updates applied? Are known vulnerabilities addressed?
- **Testing**: Are existing tests passing with updated dependencies?

**Critical Checks**:

- ✓ Compatibility verified (no breaking changes or handled appropriately)
- ✓ Security updates applied
- ✓ All tests passing
- ✓ Lock file updated (if applicable)
- ✓ Release notes reviewed (if major update)

**Scope**: Applies to all repositories; security dependencies require priority

---

**Additional High-Frequency Types** (varies by repository):

- `proto/` — Prototype/experimental work (low priority for review; exploratory only)
- `audit/` — Governance audits and compliance reviews (high priority; requires thorough review)
- `research/` — Research and investigation (informational; documents findings)
- `api/` — API changes (high priority; breaking changes require special attention)
- `schema/` — Database/data schema changes (high priority; migration safety critical)
- `migrate/` — Data/schema migrations (high priority; reversibility and safety critical)
- `automation/` — Automation scripts (medium priority; safety and error handling critical)
- `i18n/` — Internationalization changes (medium priority; completeness across all languages required)
- `ux/` — User experience improvements (medium priority; usability and accessibility critical)

---

**Usage in Code Reviews**: When reviewing a PR, CodeRabbit identifies the branch type from the PR source branch, then applies the review focus areas and critical checks documented above. This ensures feedback is contextually relevant and actionable across all repositories in the organisation.

---

## 6. Merge Discipline

- Keep branches current; resolve all conversations before merging.
- Squash merge by default; PR title becomes the squash commit. The exceptions are
  the `develop` → `main` promotion and the `main` → `develop` sync, which use merge
  commits (section 7).
- Delete short-lived branches after merge; retain `main` and `develop`.
  **[NEW]**
- Never force push to shared branches (`main`, `develop`); use protected branch settings.
- For remote teams, always communicate in PR comments and reference related issues for traceability.

---

## 7. Release & Hotfix Flow

- **Release:** Open `release/vX.Y.Z`, bump versions and changelog, run full CI, QA on staging, merge to `main`, tag, deploy.
- **Promotion exception:** the Phase 2 promotion PR (`develop` → `main`, opened by
  `releasePhase2()`) is an approved route to `main` even though its head has no `type/`
  prefix. The head must be `develop` in the same repository as the base. It merges with a
  **merge commit**, as does the `main` → `develop` sync (see section 2), never deletes
  `develop`, and the tag goes on that merge commit. The agent refuses the promotion when
  the merge could delete `develop` (automatic head-branch deletion without protection),
  so disable that setting or protect `develop` from deletion first. Where the Main Branch
  Guard is enabled, it admits this route by allowing `develop` as a head when the base is
  `main` (`isAllowedBranch`); it cannot tell the Phase 2 promotion from a manually opened
  develop-headed PR. The guard only runs for PRs targeting `main`, so it does not enforce
  this restriction on PRs targeting other bases (such as `master`).
- **Post-release sync under up-to-date protection:** when `develop` requires its head to be up
  to date, a sync PR headed by `main` is out of date whenever `develop` has commits `main`
  lacks. Open the sync from a short-lived branch that starts at `main` and merges the
  `develop` tip into it (never merge `develop` into `main` itself, which would promote
  unreleased commits), or use an approved protection exception for the sync. The sync must
  not promote unreleased `develop` commits; if a hotfix lands meanwhile, rebuild the sync
  branch from the new `main` instead of force-pushing it.
- **Hotfix:** Branch from `main` as `hotfix/<slug>`, minimal fix, PR to `main`, tag, then sync `main` back into `develop` with the merge-based procedure above - never cherry-pick it, because the hotfix commit would stay missing from `develop`'s ancestry and the next promotion stops on drift.
- **Fork heads:** the Main Branch Guard requires the head branch to live in the same
  repository as `main` for every PR targeting it, so a fork's `release/*` or
  `hotfix/*` PR is rejected as well: push the branch to the repository and open the
  PR from it.
  **[NEW]**
- Always update release notes and changelog for each release/hotfix, even when changes seem minor.

---

## 8. Quick Per-Repo Checklist

- Enable branch protections on `main` (+ `develop` if used).
- Adopt branch naming discipline; enforce via CI workflow.
- Keep `.github/labeler.yml` branch-priority/file rules aligned with the chosen prefixes; PR types remain router-owned.
- Keep exactly one canonical `type:*` label; use native Issue Types and Project fields for semantic metadata.
- Squash merge ordinary pull requests (promotions and syncs use merge commits); delete
  short-lived branches post-merge, retaining `main` and `develop`.
- Before Phase 2 runs, disable automatic deletion of head branches or protect `develop`
  with a rule that disallows deletions: the agent refuses to promote when the merge could
  delete `develop`.
- Share this strategy in repo READMEs and onboarding docs.
  **[NEW]**
- Document exceptions (e.g., legacy branches, vendor integrations) in `CONTRIBUTING.md`.

---

## 9. FAQ & Guardrails

- **Do we need `develop`?** Optional; skip if deployment model supports feature/release branches.
- **Where do we record “type of work”?** Project **Type** field (from branch) and **Issue Type** on linked issue.
- **How do `type:*` labels work?** For configured branch types, the PR router assigns one branch-derived PR type; unknown types receive the fallback template without an automatic type. The labelling agent resolves issue types and reconciles one-hot labels on `develop` PRs; other base branches require manual duplicate-type cleanup. Linear classification remains independent.
- **Can we add prefixes?** Yes—extend CI regex and project mapping together.

**[NEW]**

- **What if a branch is incorrectly named?** CI will block the PR from merging; rename the branch and re-open the PR.
- **How do I handle urgent fixes outside business hours?** Use `hotfix/`, notify the team via Slack/Teams, and ensure all protections are respected.

---

## 9.2 Decision Tree: Choosing the Right Type

Use this flowchart to select the correct branch type for your work:

```
START
  │
  └─→ Is it a new capability or feature?
      ├─ YES → Is it urgent/critical?
      │        ├─ YES → hotfix
      │        └─ NO  → feat
      │
      └─ NO → Is it a bug fix?
              ├─ YES → Is it urgent/critical?
              │        ├─ YES → hotfix
              │        └─ NO  → fix
              │
              └─ NO → Is it just tidying up (no functional change)?
                      ├─ YES → chore
                      │
                      └─ NO → What type of work is it?
                              ├─ Refactoring/restructuring   → refactor
                              ├─ Testing/tests               → test or qa
                              ├─ Documentation               → docs or content
                              ├─ Dependency updates          → deps
                              ├─ Security work               → security
                              ├─ Design/UI changes           → design or a11y or ux or ds
                              ├─ Performance optimization    → perf
                              ├─ CI/CD/Automation            → ci or build or ops
                              ├─ Database/Schema changes     → schema or migrate
                              ├─ API changes                 → api
                              ├─ Large project/epic work     → task
                              ├─ Experimental/prototype      → proto
                              ├─ Code audits/reviews         → audit
                              ├─ Research/investigation      → research
                              └─ Other → Refer to type reference (Section 9.5)
```

**Quick Decision Guide:**

| Question | Answer | Type |
|----------|--------|------|
| Is it new functionality? | Yes | `feat` |
| Is it fixing a bug? | Yes | `fix` |
| Is it urgent/critical? | Yes | `hotfix` |
| Is it just maintenance? | Yes | `chore` |
| Is it a large project? | Yes | `task` |
| Is it refactoring? | Yes | `refactor` |
| Is it tests? | Yes | `test` |
| Is it documentation? | Yes | `docs` |
| Is it dependency updates? | Yes | `deps` |
| Is it security-related? | Yes | `security` |
| Is it design/UI? | Yes | `design` |
| Is it performance? | Yes | `perf` |
| Is it CI/CD? | Yes | `ci` |
| Still unsure? | Yes | See Section 9.5 reference |

---

## 9.5 Complete Type Reference Guide

This section provides comprehensive details for all 38 allowed branch types, including purpose, when to use, template assignment, default type/priority labels, and examples. Router type/template defaults apply to every base branch for configured branch types; unknown types receive the fallback template without an automatic type. Labeler and agent PR defaults below apply only to PRs targeting `develop`; other base branches require manual labels, including `priority:critical` for `hotfix/` and `security/`. Area and language labels remain file-owned.

### **feat** — New Feature

- **Purpose**: Add new functionality or capability
- **When to Use**: New API endpoints, user features, components, enhancements, integrations
- **Template**: `pr_feature.md` | **Labels**: `type:feature`
- **Examples**: `feat/user-registration`, `feat/payment-integration`, `feat/dark-mode`

### **fix** — Bug Fix

- **Purpose**: Resolve defects and unexpected behaviour
- **When to Use**: Fix incorrect functionality, user-reported bugs, validation issues
- **Template**: `pr_bug.md` | **Labels**: `type:bug`
- **Examples**: `fix/infinite-loop-search`, `fix/validation-error`, `fix/missing-translations`

### **hotfix** — Urgent Production Fix

- **Purpose**: Address critical production issues requiring immediate deployment
- **When to Use**: Security vulnerabilities, data loss bugs, complete breakage, widespread impact
- **Template**: `pr_hotfix.md` | **Labels**: `type:release`, `priority:critical`
- **Examples**: `hotfix/critical-security-patch`, `hotfix/database-failure`, `hotfix/auth-bypass`

### **refactor** — Code Refactoring

- **Purpose**: Improve code structure without changing behaviour
- **When to Use**: Extract duplication, improve readability, simplify logic, reorganise modules
- **Template**: `pr_refactor.md` | **Labels**: `type:refactor`
- **Examples**: `refactor/api-response-structure`, `refactor/extract-helpers`, `refactor/simplify-workflow`

### **chore** — Maintenance & Non-Code Changes

- **Purpose**: Routine maintenance and cleanup tasks
- **When to Use**: Minor dependency updates, remove debug code, repository maintenance, metadata updates
- **Template**: `pr_chore.md` | **Labels**: `type:chore`
- **Examples**: `chore/update-packages`, `chore/remove-debug`, `chore/clean-fixtures`

### **task** — Scoped Unit of Work

- **Purpose**: Discrete project-bound unit of work (often part of epic or initiative)
- **When to Use**: Breaking down larger initiatives, architectural refactoring, major subsystem updates
- **Template**: `pr_task.md` | **Labels**: `type:task`
- **Examples**: `task/authentication-refactor`, `task/schema-migration`, `task/plugin-upgrade`

### **test** — Test Infrastructure & Additions

- **Purpose**: Add or improve tests (unit, integration, e2e)
- **When to Use**: New test cases, improve coverage, testing infrastructure setup
- **Template**: `pr_test.md` | **Labels**: `type:test`
- **Examples**: `test/api-integration-tests`, `test/e2e-checkout`, `test/unit-validation`

### **docs** — Documentation

- **Purpose**: Add or update user-facing and developer documentation
- **When to Use**: Write guides, create developer docs, update READMEs, write examples
- **Template**: `pr_docs.md` | **Labels**: `type:docs`
- **Examples**: `docs/installation-guide`, `docs/api-reference`, `docs/troubleshooting`

### **perf** — Performance Improvements

- **Purpose**: Optimize system performance (speed, efficiency, resources)
- **When to Use**: Query optimization, reduce bundle size, improve load times, optimize caching
- **Template**: `pr_feature.md` | **Labels**: `type:feature`
- **Examples**: `perf/query-optimization`, `perf/bundle-reduction`, `perf/lazy-loading`

### **ci** — CI/CD Pipelines & Automation

- **Purpose**: Continuous Integration and deployment workflows
- **When to Use**: Update GitHub Actions, add CI steps, automate testing/deployment
- **Template**: `pr_ci.md` | **Labels**: `type:ci`
- **Examples**: `ci/github-actions-update`, `ci/automated-deployment`, `ci/test-matrix`

### **build** — Build System & Package Changes

- **Purpose**: Update build configuration, packaging, or bundling
- **When to Use**: Update webpack, change build tools, modify build scripts
- **Template**: `pr_ci.md` | **Labels**: `type:ci`
- **Examples**: `build/webpack-update`, `build/vite-migration`, `build/npm-scripts`

### **deps** — Dependency Updates

- **Purpose**: Update or upgrade project dependencies
- **When to Use**: Update npm packages, upgrade versions, security patches
- **Template**: `pr_dep_update.md` | **Labels**: `type:dependency`
- **Examples**: `deps/upgrade-packages`, `deps/security-patch`, `deps/react-upgrade`

### **security** — Security Fixes & Hardening

- **Purpose**: Address security vulnerabilities and implement security measures
- **When to Use**: Fix vulnerabilities, implement authentication, hardening, input validation
- **Template**: `pr_security.md` | **Labels**: `type:security`, `priority:critical`
- **Examples**: `security/xss-fix`, `security/csrf-implementation`, `security/sql-injection-fix`

### **design** — Design System & UI Changes

- **Purpose**: Update design system, components, styling, or visual elements
- **When to Use**: Design system updates, component changes, styling improvements
- **Template**: `pr_design.md` | **Labels**: `type:design`
- **Examples**: `design/button-update`, `design/color-palette`, `design/form-component`

### **a11y** — Accessibility Improvements

- **Purpose**: Improve accessibility and WCAG compliance
- **When to Use**: WCAG compliance, screen reader support, keyboard navigation, colour contrast
- **Template**: `pr_a11y.md` | **Labels**: `type:a11y`
- **Examples**: `a11y/wcag-audit`, `a11y/screen-reader`, `a11y/keyboard-navigation`

### **ux** — User Experience Improvements

- **Purpose**: Improve user experience, usability, and workflows
- **When to Use**: UX improvements from feedback, usability enhancements, flow optimization
- **Template**: `pr_design.md` | **Labels**: `type:design`
- **Examples**: `ux/form-feedback`, `ux/checkout-optimization`, `ux/error-messaging`

### **i18n** — Internationalization & Localization

- **Purpose**: Add language support and internationalization features
- **When to Use**: Add language translations, implement i18n framework, RTL support
- **Template**: `pr_docs.md` | **Labels**: `type:docs`
- **Examples**: `i18n/german-translation`, `i18n/arabic-rtl`, `i18n/french-update`

### **ops** — Operations & Deployment

- **Purpose**: Operational changes, infrastructure, database migrations
- **When to Use**: Database migrations, server configuration, infrastructure setup
- **Template**: `pr_ci.md` | **Labels**: `type:ci`
- **Examples**: `ops/database-migration`, `ops/kubernetes-config`, `ops/monitoring-setup`

### **release** — Release Branches

- **Purpose**: Create release branches for version management
- **When to Use**: Prepare release branches, release testing, version bumping
- **Template**: `pr_release.md` | **Labels**: `type:release`
- **Examples**: `release/v1.2.0`, `release/v2.0.0-beta`

### **proto** — Prototype & Experimental

- **Purpose**: Experimental work, prototypes, proof-of-concept
- **When to Use**: Prototype features, experimental implementations, R&D work
- **Template**: `pr_feature.md` | **Labels**: `type:feature`
- **Examples**: `proto/caching-strategy`, `proto/ml-experiment`, `proto/database-approach`

### **ds** — Design System

- **Purpose**: Design system creation and maintenance
- **When to Use**: Design system creation, design tokens, component documentation
- **Template**: `pr_design.md` | **Labels**: `type:design`
- **Examples**: `ds/component-library`, `ds/design-tokens`, `ds/design-system-docs`

### **api** — API Changes & Endpoints

- **Purpose**: Create or update API endpoints and contracts
- **When to Use**: New REST endpoints, GraphQL changes, API versioning
- **Template**: `pr_feature.md` | **Labels**: `type:feature`
- **Examples**: `api/rest-endpoint-versioning`, `api/graphql-schema`, `api/rate-limiting`

### **schema** — Data Schema Changes

- **Purpose**: Update data structures, database schema, or data models
- **When to Use**: Database schema migrations, data model changes, field updates
- **Template**: `pr_refactor.md` | **Labels**: `type:refactor`
- **Examples**: `schema/user-model`, `schema/add-timestamps`, `schema/denormalization`

### **telemetry** — Analytics & Monitoring

- **Purpose**: Add or update analytics, monitoring, metrics, observability
- **When to Use**: Event tracking, metrics, monitoring, analytics implementation
- **Template**: `pr_ci.md` | **Labels**: `type:ci`
- **Examples**: `telemetry/event-tracking`, `telemetry/metrics`, `telemetry/monitoring`

### **content** — Content Changes

- **Purpose**: Update website content, blog posts, marketing copy
- **When to Use**: Blog updates, website copy, marketing materials, help centre articles
- **Template**: `pr_docs.md` | **Labels**: `type:docs`
- **Examples**: `content/blog-post`, `content/landing-page`, `content/faq-update`

### **seo** — Search Engine Optimization

- **Purpose**: Improve search engine visibility and SEO
- **When to Use**: SEO optimizations, meta tags, structured data, search ranking
- **Template**: `pr_feature.md` | **Labels**: `type:feature`
- **Examples**: `seo/meta-tags`, `seo/structured-data`, `seo/sitemap`

### **config** — Configuration Changes

- **Purpose**: Update system or application configuration
- **When to Use**: Configuration updates, environment variables, feature flags
- **Template**: `pr_chore.md` | **Labels**: `type:chore`
- **Examples**: `config/environment-variables`, `config/feature-flags`, `config/cache-config`

### **migrate** — Data & Code Migrations

- **Purpose**: Execute data migrations or code migrations
- **When to Use**: Data migration scripts, code modernization, feature flag removal
- **Template**: `pr_refactor.md` | **Labels**: `type:refactor`
- **Examples**: `migrate/user-table`, `migrate/legacy-removal`, `migrate/database-restructure`

### **qa** — Quality Assurance Processes

- **Purpose**: QA process improvements and testing frameworks
- **When to Use**: QA automation, test strategy, testing tools, quality metrics
- **Template**: `pr_test.md` | **Labels**: `type:test`
- **Examples**: `qa/test-automation`, `qa/regression-tests`, `qa/quality-metrics`

### **uat** — User Acceptance Testing

- **Purpose**: User acceptance testing processes and validations
- **When to Use**: UAT setup, validation scripts, acceptance criteria
- **Template**: `pr_test.md` | **Labels**: `type:test`
- **Examples**: `uat/staging-validation`, `uat/acceptance-criteria`, `uat/smoke-tests`

### **audit** — Code Review & Audit

- **Purpose**: Conduct code audits, reviews, and compliance checks
- **When to Use**: Security audits, compliance checks, code quality reviews
- **Template**: `pr_audit.md` | **Labels**: `type:audit`
- **Examples**: `audit/security-review`, `audit/gdpr-compliance`, `audit/code-quality`

### **codex** — Code Generation & AI-Assisted Development

- **Purpose**: Code generation, AI-assisted development, and automated coding
- **When to Use**: Auto-generated code, AI-assisted work, code generation tooling
- **Template**: `pr_aiops.md` | **Labels**: `type:aiops`
- **Examples**: `codex/auto-documentation`, `codex/ai-code-generation`, `codex/llm-refactoring`

### **research** — Research & Investigation

- **Purpose**: Research branches for investigation and learning
- **When to Use**: Performance benchmarks, technology evaluation, proof of concept
- **Template**: `pr_feature.md` | **Labels**: `type:feature`
- **Examples**: `research/performance-benchmarks`, `research/framework-evaluation`, `research/db-performance`

### **revert** — Revert Previous Commit

- **Purpose**: Revert a previous commit or merge
- **When to Use**: Revert bad merge, undo problematic changes, emergency rollback
- **Template**: `pr_bug.md` | **Labels**: `type:bug`
- **Examples**: `revert/pr-2345`, `revert/broken-deployment`

### **doc** — Documentation Alias

- **Purpose**: Documentation work using the singular branch alias
- **When to Use**: Guides, references, README updates and other documentation
- **Template**: `pr_docs.md` | **Labels**: `type:docs`
- **Examples**: `doc/update-contributing`, `doc/api-reference`

### **aiops** — AI Operations

- **Purpose**: AI-assisted operations and automation
- **When to Use**: Agent workflows, model operations and AI tooling
- **Template**: `pr_aiops.md` | **Labels**: `type:aiops`
- **Examples**: `aiops/agent-evaluation`, `aiops/model-routing`

### **automation** — Workflow Automation

- **Purpose**: Automation scripting and tooling
- **When to Use**: Repository automation, bots and reusable workflow helpers
- **Template**: `pr_aiops.md` | **Labels**: `type:aiops`
- **Examples**: `automation/issue-routing`, `automation/release-checks`

### **epic** — Epic Completion

- **Purpose**: Complete or merge a multi-part epic
- **When to Use**: Final integration and epic-level delivery
- **Template**: `pr_epic.md` | **Labels**: `type:epic`
- **Examples**: `epic/platform-modernisation`, `epic/label-taxonomy`

---

## 10. References

- [BRANCHING_STRATEGY.md](./BRANCHING_STRATEGY.md): Org-wide branch naming, merge discipline, and automation mapping.
- [CHANGELOG.md](../CHANGELOG.md): Changelog format, release notes, and versioning.
- [CONTRIBUTING.md](../CONTRIBUTING.md): Contribution guidelines, templates, and coding standards.
- [AUTOMATION_GOVERNANCE.md](./AUTOMATION_GOVERNANCE.md): Org-wide automation, labeling, and release strategy.
- [ISSUE_TYPES.md](./ISSUE_TYPES.md): Issue type mapping and usage.
- [ISSUE_LABELS.md](./ISSUE_LABELS.md): Label families, triage, and workflow.
- [PR_LABELS.md](./PR_LABELS.md): PR labeling, templates, and automation.
- [custom-instructions.md](../.github/custom-instructions.md): Copilot and agent instructions.
- [instructions/linting.instructions.md](../instructions/linting.instructions.md): Linting index and tool guidance.
- [instructions/coding-standards.instructions.md](../instructions/coding-standards.instructions.md): Coding standards index.
- [instructions/documentation-formats.instructions.md](../instructions/documentation-formats.instructions.md): Frontmatter schema and conventions.
- [GitHub Custom Instructions](https://github.com/lightspeedwp/.github/blob/HEAD/.github/custom-instructions.md): Org-wide guidance and AI agent usage.
- [Pull Request Template Directory](https://github.com/lightspeedwp/.github/blob/HEAD/.github/PULL_REQUEST_TEMPLATE/README.md): PR summary and best practices.

---

## 11. Appendix: Getting Started

1. Create or update org-level `.github` defaults (workflows, labeler, protections).
2. Sync labels using `gh label` or `.github/labels.yml`.
3. Add branch protection rules to every repo.
4. Share this policy in repo README and onboarding documentation.
5. Enforce via CI and maintain with regular review.

---

## 12. Advanced Practices & Troubleshooting

- For monorepos, coordinate releases and branch protection across all workspaces.
- If CI blocks a merge due to naming, run `git branch -m <old> <new>` locally, then push and re-open PR.
- Use [GitHub Branch Protection API](https://docs.github.com/en/rest/branches/branch-protection) for automation.
- Escalate persistent issues to Engineering leads via issue or Slack.

---

## 13. Onboarding & Training

- New contributors must review this document and complete onboarding modules.
- Include branch naming and merge training in onboarding sessions.
- Add cheat sheets and workflow diagrams to internal wiki.

---

> For questions or improvements, open an issue or PR in the `.github` repo.

*Have questions? Ping us on GitHub! 🐙 Made with 💚 by LightSpeedWP*
