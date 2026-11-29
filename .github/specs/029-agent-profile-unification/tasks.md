---
file_type: documentation
title: 'Tasks: Agent Profile Unification'
description: Executable task list for canonical agent profiles, Claude loading, validation and migration.
version: v1.0
last_updated: '2026-11-29'
owners: ['LightSpeed Team']
tags: ['agents', 'tasks', 'claude-code', 'validation', 'migration']
status: active
stability: experimental
domain: governance
---

# Tasks: Agent Profile Unification

**Input**: Design documents from `.github/specs/029-agent-profile-unification/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/agent-adapter.md](./contracts/agent-adapter.md)

**Tests**: Focused tests are required where validators, generators or configuration behaviour changes.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel on different files.
- **[Story]**: User story from `spec.md`.

## Phase 1: Setup

- [x] T001 Create issue #4142 and specification 029 in `.github/specs/029-agent-profile-unification/`, update `.github/specs/ALLOCATIONS.json` and `.specify/feature.json`.
- [x] T002 Apply the eight validated CodeRabbit documentation corrections in `docs/AGENT_STANDARDS.md`, `docs/HOOKS_STANDARDS.md`, `docs/PLUGINS_STANDARDS.md`, `docs/PROMPTS_STANDARDS.md`, `docs/WORKFLOWS_STANDARDS.md`, `docs/INSTRUCTIONS_STANDARDS.md`, `docs/COOKBOOKS_STANDARDS.md` and `docs/AI_REFERENCES_STANDARDS.md`.
- [x] T003 Add specification 029 to `.github/specs/CATALOG.md` and link issue #4142 from the PR body for #4141.

## Phase 2: Foundational

- [x] T004 Replace the folder/code-spec mandate in `AGENTS.md` with canonical root profiles, optional implementation folders, shared instructions and the generated index.
- [x] T005 Replace the prose-only `AGENTS.md` reference in `CLAUDE.md` with an `@AGENTS.md` import.
- [x] T006 Update `scripts/templates/agent.template.md` and `scripts/create-agent-spec.js` so implementation is optional, governance fields are present and no generated attribution footer is emitted.
- [x] T007 Add `agents/.claude-plugin/plugin.json` with an explicit canonical profile list and `.claude-plugin/marketplace.json` with source `./agents`.
- [x] T008 Align `.schemas/frontmatter.schema.json` and `schemas/agent-config.schema.json` for agent `file_type`, `title`, `last_updated` and list-valued `tools`.
- [x] T009 Consolidate `scripts/validation/validate-skills.js`, `scripts/validation/validate-agents.js`, `scripts/validation/validate-agent-frontmatter.js` and `package.json` so active profiles cannot be silently skipped.
- [x] T010 Retire or rewrite legacy folder requirements in `scripts/validation/lib/structure-checker.js`, `scripts/validation/validate-agent-hooks.cjs` and `hooks/agent-spec-validator/index.js`.
- [x] T011 Move executable shell hook entry points from `hooks/*.sh` to `scripts/hooks/` and update references, tests and documentation.

## Phase 3: User Story 1 - Canonical profile creation

- [x] T012 [US1] Add profile-only and complex-agent fixtures to the scaffold tests, including an implementation folder for the complex agent.
- [x] T013 [US1] Update `scripts/validation/__tests__/validate-skills.test.js` and agent validator tests for required governance fields, ISO dates, YAML-list tools and zero unexpected skips.
- [x] T014 [US1] Update `scripts/create-agent-spec.js` tests to prove both fixture types validate without manual repair.
- [x] T015 [US1] Update `docs/AGENT_STANDARDS.md` examples and validation commands to use the implemented contract.

## Phase 4: User Story 2 - Claude plugin loading

- [x] T016 [US2] Add adapter and marketplace fixture tests that assert explicit profile inclusion and exclusion of reference Markdown.
- [x] T017 [US2] Run pinned `claude plugin validate agents --strict --json` and `claude plugin validate .claude-plugin/marketplace.json --strict --json`.
- [x] T018 [US2] Extend `.github/workflows/documentation.yml` with pinned Claude validation after the existing plugin findings are repaired or baselined.
- [x] T019 [US2] Verify a clean Claude Code session lists plugin agents and loads shared `AGENTS.md` content through `CLAUDE.md`.

## Phase 5: User Story 3 - Shared instructions and index

- [x] T020 [US3] Point `AGENTS.md`, `docs/index.md` and `docs/AGENT_STANDARDS.md` at `docs/AGENT-INDEX.md`.
- [x] T021 [US3] Retire `agents/agent.md` or reduce it to a pointer to the generated catalogue and standards.
- [x] T022 [US3] Regenerate `docs/AGENT-INDEX.md` with `.github/scripts/generate-agent-index.js` and verify counts and links.
- [x] T023 [US3] Verify GitHub Copilot organisation discovery and filename/ID override behaviour separately from Claude plugin loading.

## Phase 6: User Story 4 - Validation and migration

- [x] T024 [US4] Audit the 32 existing root profiles in `agents/*.agent.md` and add repository governance fields to the 31 that required normalisation.
- [x] T025 [US4] Create canonical root profiles for the 35 legacy folder agents while preserving each `agents/<name>/` implementation folder.
- [x] T026 [US4] Remove or rename legacy `AGENT.md` entry files only after references, tests and indexes migrate.
- [x] T027 [US4] Repair or explicitly baseline findings in `scripts/validation/skills-baseline.json`; delete fixed entries.
- [x] T028 [US4] Run all agent validators and prove zero duplicate identifiers and zero unexpected skips.

## Phase 7: Polish and cross-cutting concerns

- [x] T029 Update `docs/AGENT_STANDARDS.md`, `docs/INSTRUCTIONS_STANDARDS.md`, `docs/HOOKS_STANDARDS.md`, `docs/PLUGINS_STANDARDS.md`, `docs/WORKFLOWS_STANDARDS.md` and `.github/specs/014-agents-restructure-consolidate/spec.md` to remove conflicting legacy requirements.
- [x] T030 Update `CHANGELOG.md` with a concise entry covering the unified profile structure and Claude adapter.
- [x] T031 Run `npm ci`, PR preflight, lint, typecheck, actionlint, Markdown/frontmatter/link checks, focused tests, changelog validation and Semgrep at the final commit.
- [x] T032 Push the final commit, resolve CodeRabbit threads, wait for green CI and request `@coderabbit full review` on PR #4141.

## Verification evidence

Checked on 2026-11-29:

- The canonical validator/schema Jest suites pass 201/201, the meta-agent suites pass 64/64, the repaired metadata suites pass 30/30, the scaffold suite passes 35/35, the migration suite passes 51/51, the generated-index suite passes 22/22 and the hook-relocation Bats suite passes 11/11.
- The real pre-commit hook integration suite passes 12/12, including impossible dates, comma-separated tools rejection and Bash 3.2-compatible staged-file collection.
- The canonical schema accepts all 67 profiles. The migration link comparison reports zero newly broken links, and the generated catalogue contains exactly 67 unique canonical entries.
- `validate:skills` checks 67 canonical profiles and seven plugin agents, inventories 478 nested implementation skills and 16 nested `AGENTS.md` files as explicitly out of scope, and passes with exactly 111 reviewed baseline findings. `validate:agents` reports 67 passed, zero failed and zero skipped; agent-hook and structure validation pass.
- Full `npm test` passes: 396 suites and 8,952 tests, with three skipped and 14 marked todo.
- PR preflight passes. The aggregate `devcheck full` reaches `npm run check` and stops only on the pre-existing whole-repository Markdown backlog (7,057 issues in 1,327 unchanged files); changed-file Markdown checks pass.
- The follow-up CodeRabbit review findings are covered by focused regressions for schema metadata, profile selection, scaffold literals, migration links, duplicate-name attribution, secret detection and strict-mode shell hooks.
- The next full-review findings are covered by regressions for non-resetting branch creation, 43 Claude tool lists, shared optional-field validation, impossible dates, angle-delimited links, one-pass scaffold replacement, registry freshness, Phase 4 profile inventory and large-body hook pipelines.
- The latest full-review findings are covered by regressions for prototype-safe catalogue grouping, Claude-native TDD tools, original-YAML parsing and repair-only rewrites, Markdown-safe scaffold destinations, one-pass fence scanning and large command selectors.
- The resumed full-review findings are covered by regressions for release tool boundaries, CRLF profiles, Date and timestamp normalisation, nested-link rebasing, write-before-delete migration, scaffold flags and body text, Bash 3.2 hooks, scoped tools schemas and registry deletion/version projection.
- The verification-review findings are covered by regressions for CRLF migration input, all inline-title forms, the second Bash 3.2 pre-commit hook, canonical Phase 4 conformance and the hook input documentation.
- The latest full-review findings are covered by regressions for Markdown table escaping, relative guidance links, linting shell access, shared frontmatter splitting, code-safe link migration, canonical hook routing, NUL-delimited registry paths, standalone Claude imports, duplicate profile names, parse-status separation and registry type changes.
- ShellCheck, actionlint, focused ESLint and changed-file Markdown checks pass.
- Claude Code 2.1.332 strict validation passes for the adapter and marketplace. An isolated marketplace installation loads all 67 plugin agents, including the Claude-specific planning adapter; `/context all` lists repository `CLAUDE.md` and imported `AGENTS.md` as memory files. The planning adapter resolves its canonical prompt through `${CLAUDE_PLUGIN_ROOT}/plan.agent.md` so the installed plugin works outside this repository.
- GitHub Copilot organisation discovery and repository override precedence are documented separately in `docs/AGENT_STANDARDS.md`; the canonical root profiles use the organisation `.github` layout.

## Dependencies

- T004–T011 block all user stories.
- T012–T015 depend on T004, T006, T008 and T009.
- T016–T019 depend on T005 and T007.
- T020–T023 depend on T004, T005 and T007.
- T024–T028 depend on T008–T013.
- T029–T032 depend on all user stories.

## Parallel opportunities

- T004, T006, T007 and T011 can proceed in parallel after T002.
- T008, T009 and T010 can proceed in parallel after the profile contract is agreed.
- T012–T015 and T016–T019 can proceed in parallel after foundational validation and adapter work.
- Migration batches T024–T027 can be split by agent family once T028's audit script is stable.

## Implementation strategy

1. Land governance, documentation corrections and the canonical contract.
2. Add the adapter and align validators/scaffolding.
3. Migrate profiles in batches with validation after each batch.
4. Enable pinned platform CI once the baseline is clean.
5. Complete final gates, resolve review threads and request a fresh full CodeRabbit review.
