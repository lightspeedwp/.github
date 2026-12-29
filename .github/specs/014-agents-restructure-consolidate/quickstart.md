---
file_type: "documentation"
title: "Quickstart: End-to-End Validation Scenarios"
description: "Five runnable validation scenarios for the specification 014 agent restructuring work."
version: "v1.0"
last_updated: "2026-12-02"
author: "LightSpeed Team"
maintainer: "LightSpeed Team"
tags: ["agents", "skills", "standards", "spec-kit", "spec-014"]
status: "draft"
owners: ["LightSpeed Team"]
stability: "experimental"
domain: "governance"
language: "en-GB"
---

# Quickstart: End-to-End Validation Scenarios

**Version**: 1.0 | **Last Updated**: 2026-09-18

> **Structure authority (2026-12-02)**: The structure adopted on [GIT-2302](https://linear.app/lightspeedwp/issue/GIT-2302) and delivered by GIT-3041 supersedes the legacy seven-component folder requirement in this document. Every active agent has one canonical root `agents/<name>.agent.md` profile; `agents/<name>/` implementation folders are optional; `package.json`, `CHANGELOG.md` and `config/` are required only where executable agent code exists; working instructions live in root `AGENTS.md` and `AGENT.md` is retired. See [spec.md](./spec.md).

This guide documents 5 runnable validation scenarios that prove Phase 1 implementation works end-to-end.

---

## Scenario 1: Broken Reference Audit & Remediation

**Objective**: Verify that broken references from agent renames are detected and fixed.

**Prerequisites**:

- Phase 1 Setup complete (audit scripts available)
- Agent files have been renamed/reorganized (per refactor/agents-resturcturing branch)

**Run**:

```bash
npm run audit:broken-refs
```

**Expected Output**:

- JSON report in `.github/reports/agents/broken-references-audit.json`
- Report lists all broken imports, script paths, workflow references
- Each issue has: location, severity, suggestion, auto_fixable flag

**Validation**:

- ✓ All broken references identified (should match known renames)
- ✓ Critical issues marked correctly
- ✓ Auto-fixable references have fix suggestions
- ✓ After applying fixes, dependent scripts execute successfully

---

## Scenario 2: Agent Folder Structure Standardization

**Objective**: Verify every active agent has one canonical root `*.agent.md` profile and that implementation folders with code retain their supporting files.

**Run**:

```bash
npm run audit:structure
```

**Expected Output**:

- JSON report listing each agent's conformance status
- Agents with one canonical root `*.agent.md` profile whose frontmatter satisfies FR-002 (`name` and `description` present) and all applicable implementation-folder checks passed (including required tests): ✓ PASS
- Agents without a canonical profile, with incomplete FR-002 frontmatter, or with implementation code failing a configuration, documentation or test check: ⚠ NEEDS_REMEDIATION

**Validation**:

- ✓ 100% of active agents have one canonical root `*.agent.md` profile (or are flagged as needing remediation)
- ✓ Every implementation folder with code retains relevant configuration, documentation and tests
- ✓ PASS is reported only when the canonical profile has valid FR-002 frontmatter and all applicable implementation-folder checks pass
- ✓ No agent without a canonical profile remains undetected

---

## Scenario 3: Skill Deduplication Detection

**Objective**: Verify duplicate and near-duplicate skills are identified.

**Run**:

```bash
npm run audit:dedup
```

**Expected Output**:

- JSON report in `.github/reports/agents/deduplication-audit.json`
- Lists exact matches (100% hash) and near-duplicates (85%+ similarity)
- Each duplicate entry includes: skill IDs, similarity score, consolidation recommendation

**Validation**:

- ✓ All exact duplicate skills identified
- ✓ Near-duplicates flagged with similarity scores
- ✓ Recommendations include which skill to use as source of truth
- ✓ No truly duplicate skills missed by audit

---

## Scenario 4: Agent Registry Generation & Validation

**Objective**: Verify registries are auto-generated correctly from filesystem state.

**Run**:

```bash
npm run audit:registry
```

**Expected Output**:

- `agents/registry.json` (consolidated agent registry)
- `agents/{agent-id}/registry.json` (per-agent registries, only for agents with an implementation folder)
- `skills/registry.json` (consolidated skills registry)

**Validation**:

- ✓ All agents listed in consolidated registry with correct metadata
- ✓ All skills listed with category, type, compliance status
- ✓ Registry files valid JSON per `contracts/registry-schema.json`
- ✓ Skill dependencies traceable via `used_by` field
- ✓ Registry reflects current filesystem state (no drift)

---

## Scenario 5: Skill Compliance Validation

**Objective**: Verify agent skills are validated against agentskills.io specification.

**Run**:

```bash
npm run validate:compliance
```

**Expected Output**:

- JSON report in `.github/specs/014-agents-restructure-consolidate/reports/compliance-validation-report.json`
- Per-skill violation details with remediation steps
- Summary: total skills, compliant count, violation count, compliance percentage

**Validation**:

- ✓ All skills assessed for agentskills.io compliance
- ✓ Violations correctly categorized as blocking or warning
- ✓ Compliance percentage calculated accurately
- ✓ Remediation steps are actionable and specific

---

## Running All Scenarios

```bash
npm run audit:all
```

This runs all validation scenarios sequentially and produces a consolidated report showing overall restructuring status.

---

## Next Steps After Validation

1. If all scenarios pass: Phase 1 implementation is complete; ready for PR
2. If failures detected: Review `.github/reports/agents/` for detailed findings; apply recommended fixes; re-run validation
3. Phase 2: Begin linting, test creation, and comprehensive documentation phases

---

For detailed data structures, see:

- [data-model.md](./data-model.md) - Entity definitions and validation rules
- [contracts/registry-schema.json](./contracts/registry-schema.json) - Registry JSON schema
- [contracts/audit-report-format.md](./contracts/audit-report-format.md) - Audit report format
- [contracts/compliance-validation-report.md](./contracts/compliance-validation-report.md) - Compliance report format
