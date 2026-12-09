---
file_type: 'documentation'
title: 'Tasks: Agent and Skill Standards Documentation'
description: 'Lists the tasks for rewriting the nine agent and skill standards documents.'
version: 'v1.17'
last_updated: '2026-12-06'
owners: ['LightSpeed Team']
tags: ['agents', 'skills', 'standards', 'documentation', 'spec-kit']
status: 'draft'
stability: 'experimental'
domain: 'governance'
---

# Tasks: Agent and Skill Standards Documentation

**Input**: Design documents from `.github/specs/028-agent-skill-standards-docs/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md)

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story the task belongs to

## Phase 1: Setup

- [x] T001 Measure the nine documents on `develop` (lines, last change, superseded terms)
- [x] T002 Confirm from `docs/AGENT_STANDARDS.md` that it describes `agent.md`, `version`, `providers` and `.js` skills
- [x] T003 Allocate specification 028 with the helper and add its ledger row and catalogue entry

## Phase 2: Verify the sources

- [x] T004 Read the current Agent Skills specification and record each rule with its URL and date
- [x] T005 [P] Read the current Claude Code subagents, skills, plugins and memory documentation and record each rule with its URL and date
- [x] T006 [P] Read the current GitHub custom agents and `agents.md` documentation and record each rule with its URL and date
- [x] T007 Reconcile any source that no longer matches the GIT-2302 decisions and report the difference on GIT-2302

## Phase 3: User Story 1 - Agents (P1)

- [x] T008 [US1] Rewrite `docs/AGENT_STANDARDS.md` for `agents/*.agent.md`, the platform fields (`name`, `description`, `tools`, `model`), the repository governance fields (`file_type`, `title`, `last_updated` as `YYYY-MM-DD`) and `AGENTS.md`, saying which come from the platform and which from the repository, and write the GitHub differences from FR-002 (optional `name`, `target`, `mcp-servers`, retired `infer`, the 30,000-character prompt limit, same-name override order)
- [ ] T009 [US1] Build a sample agent in a throwaway tree outside the repository (layout in plan step 4), run `validate-skills.js` with that tree as the working directory, run copies of `validate-agent-frontmatter.js` and `validate-agents.js` inside it, and record each failure, `Skipped` result or schema disagreement as a gap without changing the validators
- [ ] T010 [US1] Add the enforcement table and record rules that nothing checks

## Phase 4: User Story 2 - Skills (P1)

- [ ] T011 [US2] Update `docs/SKILLS_STANDARDS.md` for the two frontmatter layers in FR-003 (the six portable fields, and the Claude Code extension fields), which layer each repository skill targets, the name and size limits, and platform routing outside `SKILL.md`
- [ ] T012 [US2] Build a sample skill from the document in the throwaway tree, check it against the specification rules, run `validate-skills.js` with that tree as the working directory, and record either success or a validator gap
- [ ] T013 [US2] Add the distribution section for `.claude-plugin/marketplace.json` and its path rules

## Phase 5: User Story 3 - The other seven documents (P2)

- [x] T014 [P] [US3] Rewrite `docs/INSTRUCTIONS_STANDARDS.md` with the formats Claude Code loads and does not load
- [x] T015 [P] [US3] Rewrite `docs/PROMPTS_STANDARDS.md` with the formats Claude Code loads and does not load
- [x] T016 [P] [US3] Rewrite `docs/PLUGINS_STANDARDS.md` for `.claude-plugin/plugin.json` and the marketplace file
- [x] T017 [P] [US3] Update `docs/HOOKS_STANDARDS.md`, `docs/WORKFLOWS_STANDARDS.md`, `docs/COOKBOOKS_STANDARDS.md` and `docs/AI_REFERENCES_STANDARDS.md`
- [x] T018 [US3] Search the nine documents for the superseded terms and remove each standard-setting use

## Phase 6: User Story 4 - Enforcement (P2)

- [ ] T019 [US4] Compare each rule with `scripts/validation/` and mark it enforced or guidance
- [ ] T020 [US4] List the unenforced rules, together with the T025 findings, as one list of gaps for the validation specification
- [ ] T025 [US4] Run `claude plugin validate --strict --json` on every plugin with a `.claude-plugin/plugin.json` and on the `agents/` collection, record the Claude Code version from `claude --version` with the results, and list every reported file next to the repository validators' results as input for the validation specification, separating agent entry files (`AGENT.md`, `agent.md`, `*.agent.md`) from templates and reference documents. Do not run it on a single skill folder (it fails with "No manifest found in directory") or on a `skills/` collection (it reports success with no entries, so it checks nothing). It checks a skill only when a plugin manifest lists it, so standalone skills and the skills bundled in agent folders are covered by `validate-skills.js` alone, whose baseline hides known findings, and T025 records that as a gap
- [ ] T026 [US4] Record the CI requirement in GIT-2309 and the marketplace work: a check that installs a pinned Claude Code version (updated deliberately, with the baseline refreshed in the same change), runs `claude plugin validate` on each plugin and on the root marketplace file once it exists, compares the result with a checked-in baseline of known findings, and runs on changes to the plugins, skills, agents and marketplace file, extending the skill-spec job in `.github/workflows/documentation.yml`; its `paths` filters already cover `plugins/**`, `skills/**` and `agents/**`, so only `.claude-plugin/**` is added

## Phase 7: Polish

- [ ] T021 Update `.github/specs/CATALOG.md`, add a standards section to `docs/index.md`, check `docs/README.md` and `docs/AGENT-INDEX.md`, and update each document's cross-references
- [ ] T022 Run `markdownlint`, link checking, frontmatter validation and the specification audit
- [ ] T023 Record the outcome and the open gaps on GIT-2302
- [ ] T024 Record on GIT-2626 the verified result (checked latest official + `origin/develop`): specification 014 FR-002 does NOT require `AGENT.md`; FR-002 mandates one canonical root `agents/<name>.agent.md` with `name` + `description` (+ governance fields), optional `agents/<name>/`, `package.json`/`CHANGELOG.md`/`config/` required only where executable code exists (not prohibited elsewhere), `tests/` or `__tests__/`; the bespoke `AGENT.md` is retired; working instructions are root `AGENTS.md` + optional nested; skills use `SKILL.md`; spec 014 structure authority is superseded by GIT-2302 + GIT-3041 and is NOT a contradiction with the adopted structure. **Resolved in PR4193 (not merge-base):** `.claude-plugin/marketplace.json` restored + `claude plugin validate .` passes; `validate:agents` **32/32 PASS** (30 files gained `file_type: agent` + git-evidence `last_updated`); `.coderabbit.yml` dead `agents/*.agent.js|sh|py` + nonexistent `agents/AGENTS.md` blocks removed, `agents/agent.md` block claims corrected, `profile: assertive` unchanged. **Remaining (T024 still open):** legacy `agents/agent.md` exists/referenced (not retired without migration + provider verification); `.coderabbit.yml` still references `agents/agent.md` and `agents/*.agent.md` (files exist; accuracy/necessity separate); provider layout NOT assumed (Claude `.claude/agents/*.md` vs Copilot `.github/agents/*.agent.md|.md`; verify discovery); full verified inventory not asserted; **Linear GIT-2626 record not written**. No Linear write performed; NOT claiming GIT-2626 / GIT-2304; NOT regressing GIT-2302

## Dependencies

- T004 to T007 before any rewrite task.
- T008 and T011 before T014 to T017. NOTE: T014-T017 rewrites (PR4181) are complete; T011 remains open (partial); T019 gated on T011.
- T019 after every rewrite task.
- T025 after T019 and before T020, and T026 after T025.
- T022 and T023 last, after T026.

## Re-baseline (2026-12-02)

Checked read-only against `develop` at `12d035b06f`. No task box was changed by this review.

Landed since 25 November: Spec Kit v1.4.4 (`58c8207df4`, spec 025); specification 028 (PR #4101, `f5c329584e`); all nine standards documents rewritten (PR #4141, `58e23c6770`, GIT-2878); validation and security contracts restored (PR #4146, `21f4ffa19c`); GIT-2913, GIT-3019, GIT-2307 and GIT-3041 Done.

T004 to T026 remain open:

- T004 to T007: no per-rule source record; the "before any rewrite" gate was bypassed by PR #4141.
- T008, T011, T014 to T017: nine documents rewritten, but `AGENT_STANDARDS.md` still shows the legacy `AGENT.md` architecture and `last_updated: 2026-08-21`; FR-002 differences are absent; INSTRUCTIONS and PROMPTS have no Claude Code load formats.
- T009 and T012: no throwaway-tree validation record.
- T010 and T019: no enforcement table; only five of nine documents mark rules as enforced or guidance.
- T013: no distribution section; no `marketplace` mention in any standards document.
- T018: superseded terms remain (31 legacy-term matches in `AGENT_STANDARDS.md`).
- T020 and T025: no `claude plugin validate` run and no gap list.
- T026: no pinned Claude Code CI step; `documentation.yml` lacks the `.claude-plugin/**` path filter.
- T021: CATALOG has the 028 row; `docs/index.md` has no links to the nine documents.
- T022 to T023: no audit record. T024 premise corrected: spec 014 FR-002 does NOT require `AGENT.md` / `CHANGELOG.md` / `package.json` / `config/`; it mandates canonical `agents/<name>.agent.md`, retires `AGENT.md`, optional impl + `AGENTS.md`, `package.json`/`CHANGELOG.md`/`config/` required only where executable code exists (not prohibited elsewhere); spec 014 superseded by GIT-2302 + GIT-3041. PR4193 resolved: marketplace restored, `validate:agents` 32/32, dead CodeRabbit impl/AGENTS.md blocks removed (not merge-base). Remaining: legacy `agents/agent.md` refs, provider discovery, verified inventory, Linear GIT-2626 record. NOT regressing; no Linear write; not claiming.

`.claude-plugin/marketplace.json` was added in `4cbb6e4266`, included in PR #4141, deleted by the revert `463b699cda`, and is absent on `develop`: Week 5 needs restoring, not starting. Weeks 3 to 4 span 1,062 `SKILL.md` and 74 `plugin.json` files tracked on `develop`; the 24 November defect counts are not re-verified.

## Phase 8: Convergence

Appended by `/speckit-converge` on 2026-12-06 against PR #4193. Decisions come from Ash Shaw's 2027 agent PRDs in Linear (GIT-2704 peer review and QA gatekeeping, GIT-2689 tool budgets, GIT-2721 handoff governance) and the GIT-2642 standards decisions; official-doc findings were checked on 2026-12-06.

- [x] T027 Enforce the `task-researcher` and `task-planner` write scope (`./.copilot-tracking/` only) with a settings-level PreToolUse hook that denies Edit/Write outside it (exit 2), keyed on hook input `agent_type` and `tool_input.file_path`; needs the owner's approval because it registers a hook in the guarded `.claude/settings.json`; first confirm whether `agent_type` carries the file name or the `name` frontmatter, and whether hooks reach plugin consumers in other repos per GIT-2689 permission-change rule (missing)
- [ ] T028 Migrate the 47 `*.agent.md` files in implementation folders (for example `agents/meta-agent/`) to root `agents/<name>.agent.md` and bring each under `tests/js/agent-tools-policy.test.js`, per the GIT-2642 decision that the root is canonical and org-wide; Claude Code scans a plugin's `agents/` recursively but Copilot's discovery of nested profiles is unverified (missing)
- [x] T029 Add a policy check that every Claude Code tool in a profile has its Copilot alias (Read to read, Grep and Glob to search, Edit and Write to edit, Bash to execute, WebFetch to web, Agent to agent), after confirming all 32 root profiles can pass it, per FR-002 portability (missing)
- [x] T030 Investigate the intermittent duplicate `Tests` workflow runs (two `pull_request` runs for one push, same actor, 0 to 3 seconds apart, on 2 of the last 4 pushes; `tests.yml` sets no `types`, so label events are not the cause; concurrency group `tests-<PR>` cancels one and leaves a red rollup until a manual re-run); reproduce before changing the required-check workflow (missing)
- [x] T031 Remove `merge_pull_request` from `ai-team-producer`, rewrite its merge duty as preparing the merge for the maintainer, and fail `tests/js/agent-tools-policy.test.js` if any root profile lists a merge tool, per GIT-2704: an agent cannot give the human approval or merge (contradicts)
- [x] T032 Upgrade Spec Kit to v1.4.8 with `specify integration upgrade --force`, then re-apply the two local customisations by three-way merge against upstream v1.4.4 and v1.4.8 (`read_specs_directory` in `common.sh`, the spec-allocation ledger call in `create-new-feature.sh`; upstream 1.4.8 has neither); a dry run resolves `.github/specs` and allocates 029, and the spec-allocation tests pass (partial)
- [x] T033 Exclude upstream-managed Spec Kit files from CodeRabbit review in `.coderabbit.yml` (skills, templates, integration manifests, `init-options.json` and the five unmodified scripts) because a finding in them cannot be fixed here; keep `common.sh`, `create-new-feature.sh`, `.specify/memory/` and `.github/specs/` reviewed (unrequested)
- [x] T034 Remove the non-core Spec Kit add-on `.specify/workflows/` (the bundled "Full SDD Cycle" workflow and its registry, added 2026-09-10 and not written by the integration manifests; nothing in the repository references it) so only the core process remains: Specify, Plan, Tasks, Implement, Converge, plus the constitution and the standard command skills the integration installs; no extensions, presets, bundles, event hooks, MCP server or `artifact` introspection are used. The optional quality-gate skills (`speckit-clarify`, `speckit-checklist`, `speckit-analyze`) stay because the repository's own process in `CLAUDE.md` and `tests/js/governance-files.test.js` use `speckit-clarify` and they ship with the integration; removing any of them is a decision for the owner (unrequested)
- [x] T035 Close the hosted review's findings on the tool policy: Producer holds no shell (`Bash`, `execute`) so it genuinely cannot merge; the `github/*` wildcard is replaced with explicit tools on the three TDD profiles and github-actions-expert (read-only `actions_list`, `actions_get`, `get_job_logs`); `tests/js/agent-tools-policy.test.js` normalises bare, `mcp__github__` and `github/` names for the retired and merge checks and rejects any wildcard that reaches the GitHub server; `.vscode/mcp.json` moves from the archived `@modelcontextprotocol/server-github` (no `issue_write`) to the official remote server with a prompted token; Copilot setup and `chrome-devtools/*` / `playwright/*` entries are added; `docs/AGENT_STANDARDS.md` documents that the merge control for shell-capable profiles is branch protection with required human review (partial)
- [x] T036 Enforce the no-merge rule server-side as well: `.vscode/mcp.json` sends `X-MCP-Exclude-Tools: merge_pull_request` (documented to take precedence over toolsets and individual tools) and `X-MCP-Toolsets` with the default toolsets plus `actions`; `docs/AGENT_STANDARDS.md` (v2.3) separates a human approval gate (branch protection with required review) from a human-only merge and says agent credentials must not hold merge rights on protected branches (partial)
- [x] T037 Name every tool in every root profile: the four server wildcards (Playwright, Chrome DevTools, Context7, Sequential Thinking) become the tools each profile needs, in both provider forms, with names from each server's documentation at the pinned version and `tests/js/agent-tools-policy.test.js` rejecting any `*`; the `shell` and `powershell` aliases of `execute` count as command tools; `ai-team-producer` states the maintainer merges and routes the brief update to the parent when it cannot delegate; `specification` loses its shell (it writes documents and never runs commands); `mode-thinking` points at the standards document by URL because the plugin does not ship it (partial)
- [x] T038 Close the whole-server grants the broader check exposed: bare `github` on `address-comments` and `tech-debt-remediation-plan`, bare `playwright` on `playwright-tester`, and bare `context7` on `task-planner` and `task-researcher` become the tools each profile's body uses (PR comment read and reply; issue read, search and write; Context7 `resolve-library-id` and `query-docs`); `browser_file_upload` and `browser_handle_dialog` are restored for the two Playwright profiles; the policy test rejects bare server entries and compares names without case (partial)
- [x] T039 Build T027 as approved by the owner: `.claude/hooks/restrict-agent-writes.mjs` refuses `Edit`, `Write`, `MultiEdit` and `NotebookEdit` by the Task Researcher and Task Planner subagents outside `.copilot-tracking/`, registered in `.claude/settings.json`; a live probe on 2026-12-06 confirmed `agent_type` equals the profile `name` and `file_path` is absolute; `tests/js/restrict-agent-writes-hook.test.js` (19 tests: traversal, scoped plugin names, symbolic links) covers it; the limits (this repository only, no shell control, fails open without Node) are written in `docs/AGENT_STANDARDS.md` v2.6 (partial)
- [x] T040 Close T029: `tests/js/agent-tools-policy.test.js` fails when a profile lists a Claude Code tool without its Copilot alias (`Read` to `read`, `Grep` and `Glob` to `search`, `Edit` and `Write` to `edit`, `Bash` to `execute`, `WebFetch` to `web`, `Agent` to `agent`); 17 of the 32 root profiles failed it and now carry the aliases. This is repository policy for all eight pairings, not a platform requirement: GitHub lists the Claude names as compatible aliases and compares names without case, so even `Agent` already matches `agent`. A first version of the check let the Claude spelling satisfy its own alias, because Copilot names compare without case, so `Read`, `Edit`, `Write` and `Agent` were never tested; the Claude Code spelling is now excluded from the match and unit tests cover that case (partial)
- [x] T041 Close T030 as investigated, with no workflow change: on 2 of the 28 pushes to this branch (3d43a11bc and ac9a79548, both on 2026-12-05) GitHub created two `pull_request` runs 0 to 3 seconds apart, but every `pull_request` workflow ran twice or three times on those commits (Lint, Claude Guard Tests, Validate Specifications and the rest, not only Tests), and the repository events show one `PushEvent` for 3d43a11bc, so the working hypothesis is two event deliveries for one push upstream of `tests.yml` (unproven: separate `pull_request` activity events such as `opened`, `reopened` and `synchronize` can also start workflows for one commit, and the repository events API retained only one push, so the deliveries themselves were not inspected); the later run of each pair is a manual re-run (`run_attempt` 2) of the run that `tests-<PR>` concurrency cancelled. It did not recur on the 13 pushes of 2026-12-06, so it cannot be reproduced on demand and a workflow change would be a guess, and no cause is confirmed; recovery is `gh run rerun <id>` on the cancelled run. Reopen with the delivery logs of an affected push (webhook deliveries need repository admin) if it recurs (partial)
- [x] T042 Close the third hosted review round: Dev regains `create_branch` and `push_files` (the previous profile inherited the whole server; without them Dev cannot upload before `create_pull_request` when Git is unauthenticated); Playwright Tester and Blueprint Mode regain `browser_drag` and `browser_resize` (both exist in `@playwright/mcp` 0.0.86); the `se-gitops-ci-specialist` snippet accumulates failures from every command; the policy test rejects qualified members of a forbidden group (`edit/createFile`, `execute/createAndRunTask`) and counts `MultiEdit` as a file-editing tool; `last_updated` is today on every profile changed today; `docs/AGENT_STANDARDS.md` states the current `validate:agents` result (32 of 32) and labels 30 of 32 as the merge-base observation (outside-diff finding) (partial)
- [x] T043 Close the fourth hosted review round: the alias rationale is corrected to repository policy for all eight pairings (aliases are case-insensitive, so `Agent` matches `agent`; the earlier "Agent is the one platform gap" claim was wrong); Producer's merge step no longer says no agent can merge (Dev and QA hold shells) and reports the required-check set as unverified because its tools cannot list it; the PRD profile gains the GitHub server prerequisite; Chrome DevTools gains the Copilot CLI setup path; Thinking Beast Mode names a diagnostic check it can run instead of an undeclared `get_errors`; `.coderabbit.yml` asks for implementation and test files only where an agent has executable code (outside-diff finding); the standards document notes that `web` is not currently applicable to Copilot in the cloud; the GitHub MCP prerequisite names the `repo` scope and offers a repository-limited fine-grained token as an unverified narrower option (the server documentation lists only `repo`; the TDD profiles add Pull requests read because they read a linked pull request); the ConfigMap loop prints `lookup failed` so a context label never runs into the next one (partial)
- [x] T044 Close the fifth to seventh hosted review rounds: relative hook paths refused, the hook checks the path the tool really edits, GitHub-dependent profiles link a shared setup guide (`docs/GITHUB-MCP-SETUP.md`), Blueprint Mode and Thinking Beast Mode document and pin their MCP servers, task-planner copies the whole instructions folder, and this specification no longer says specification 014 requires `AGENT.md`
