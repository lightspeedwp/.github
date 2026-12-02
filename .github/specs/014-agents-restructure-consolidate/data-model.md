---
file_type: "documentation"
title: "Data Model: Agent & Skill Registries"
description: "Entity definitions and validation rules for specification 014 agent and skill registries."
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

# Data Model: Agent & Skill Registries

**Date**: 2026-09-18 (Enhanced with Clarifications) | **Phase**: 1 Design | **Status**: Ready for Implementation

> **Structure authority (2026-12-02)**: The structure adopted on [GIT-2302](https://linear.app/lightspeedwp/issue/GIT-2302) and delivered by GIT-3041 supersedes the legacy seven-component folder requirement in this document. Every active agent has one canonical root `agents/<name>.agent.md` profile; `agents/<name>/` implementation folders are optional; `package.json`, `CHANGELOG.md` and `config/` are required only where executable agent code exists; working instructions live in root `AGENTS.md` and `AGENT.md` is retired. See [spec.md](./spec.md).

## Entity Definitions

### Agent

**Core Attributes**

- `id` (string): Unique agent identifier, matches folder name (e.g., "prd-agent")
- `name` (string): Human-readable name
- `description` (string): Purpose and capabilities
- `version` (string): Semantic version (e.g., "1.0.0")
- `folder_path` (string): Relative path from repo root to the canonical profile (e.g., "agents/prd-agent.agent.md"); optional implementation folder at "agents/prd-agent/"
- `status` (enum): one of `active`, `deprecated`, `in-restructure`, `needs-remediation`

**Metadata**

- `created_date` (ISO 8601): Creation date
- `last_modified` (ISO 8601): Last update date
- `restructure_priority` (enum): P1, P2, P3 (from spec)
- `owner_team` (string): Responsible team

**Folder Structure** (adopted 2026-12-02; supersedes Decision 1)

- `agents/<name>.agent.md` - Canonical profile (required for every active agent), with `name` and `description` frontmatter
- `AGENTS.md` - Root working instructions (optional nested copy in the implementation folder)
- `agents/<name>/` - Optional implementation folder, present only where code, configuration, documentation or tests are needed
- `package.json`, `CHANGELOG.md`, `config/` - Required only where executable agent code exists
- `tests/` or `__tests__/` - Test files for implementation code (framework: Jest/Bats/Playwright)

**Relationships**

- `skills` (array): Skill IDs used by this agent
- `depends_on` (array): Agent IDs this depends on
- `references_scripts` (array): Script paths referenced

**Validation Rules**

- `id` must match the canonical profile filename (e.g., "agents/prd-agent.agent.md" has id="prd-agent")
- `version` must follow semantic versioning
- `folder_path` must point to an existing canonical profile
- One canonical root `*.agent.md` profile must exist for every active agent
- `dependencies` must reference existing agents (no dangling refs)

**Lifecycle States**

```
PENDING 
  → IN_RESTRUCTURE (restructuring work begins)
  → COMPLETED (all checks pass)
  → NEEDS_REMEDIATION (failures detected; require fixes)
```

---

### Skill

**Core Attributes**

- `id` (string): Unique skill identifier (e.g., "broken-refs-finder")
- `name` (string): Human-readable name
- `version` (string): Semantic version
- `location` (enum): `root` (in `skills/` folder) or agent ID (in agent folder)
- `category` (string): Categorical subfolder (per Decision 2: validation, audit, reporting, registry, etc.)
- `description` (string): What the skill does
- `type` (string): agentskills.io skill type (action, query, transform, etc.)
- `status` (enum): `active`, `deprecated`, `in-development`

**Naming Convention** (per Decision 2: Skills Naming)

- Pattern: `{category}/{scope}-{title}`
- Examples: `validation/broken-refs-finder`, `audit/structure-checker`
- Full path: `skills/{category}/{scope}-{title}/`

**Compliance Attributes**

- `agentskills_compliant` (boolean): Passes agentskills.io validation
- `compliance_violations` (array): List of missing/invalid fields
- `last_validated_date` (ISO 8601): Last compliance check
- `schema_version` (string): agentskills.io spec version

**Deduplication Attributes**

- `content_hash` (string): SHA-256 hash of implementation
- `semantic_similarity_score` (number): Similarity to other skills (0–1)
- `duplicate_of` (string, optional): Source skill ID if duplicate

**Relationships**

- `used_by` (array): Agent IDs that use this skill
- `depends_on` (array): Skill IDs this depends on
- `has_tests` (boolean): Whether tests exist

**Validation Rules**

- `id` and `name` must be unique within location
- `version` must follow semantic versioning
- `type` must be valid agentskills.io skill type
- `used_by` agents must exist
- `content_hash` must be deterministic

---

### Agent Registry

**File Locations**

- Consolidated: `agents/registry.json` (all agents)
- Per-agent: `agents/{agent-id}/registry.json` (single agent with an implementation folder)

**Entry Fields** (per Decision 4: Registry Format)

- `id` (string): Unique agent identifier
- `name` (string): Human-readable name
- `version` (string): Semantic version
- `folder_path` (string): Relative path from repo root
- `status` (enum): active, deprecated, in-restructure, needs-remediation
- `skills` (array): Skill IDs used by this agent
- `depends_on` (array): Agent IDs this depends on
- `references_scripts` (array): Script paths referenced

**Generation & Maintenance** (per Decision 4)

- Auto-generated from filesystem state
- Never manually maintained
- Regenerated on-demand via CLI: `npm run audit:registry`
- Can be integrated into pre-commit hooks or CI/CD

---

### Skill Registry

**File Locations**

- Consolidated: `skills/registry.json` (all skills)
- Per-category: `skills/{category}/registry.json` (skills in category)

**Entry Fields**

- `id` (string): Unique skill identifier
- `name` (string): Human-readable name
- `version` (string): Semantic version
- `location` (string): root or agent ID
- `category` (string): Categorical subfolder
- `type` (string): agentskills.io skill type
- `status` (enum): active, deprecated, in-development
- `agentskills_compliant` (boolean): Compliance status
- `compliance_violations` (array): Missing/invalid fields
- `used_by` (array): Agent IDs that use this skill

**Generation & Maintenance** (per Decision 4)

- Auto-generated from filesystem scan of `skills/` and `agents/*/skills/`
- Preserves categorical organization
- Regenerated on-demand via CLI

---

## State Transitions

### Agent States

```
PENDING → IN_RESTRUCTURE → COMPLETED
              ↓
         NEEDS_REMEDIATION
```

**Transition Rules**:

- PENDING → IN_RESTRUCTURE: Manual transition when restructuring work begins
- IN_RESTRUCTURE → COMPLETED: Automatic only when the canonical profile is verified, implementation-folder checks pass where code exists, and all referenced skill dependencies resolve (a missing dependency keeps the agent in restructuring, per spec.md)
- IN_RESTRUCTURE → NEEDS_REMEDIATION: Automatic when structure checks fail
- NEEDS_REMEDIATION → IN_RESTRUCTURE: Manual transition after fixes applied

### Skill States

```
IN_DEVELOPMENT → ACTIVE → DEPRECATED
```

**Transition Rules**:

- IN_DEVELOPMENT: New skills being created
- ACTIVE: Publicly available and maintained
- DEPRECATED: Marked for removal; has migration path

---

## Validation & Constraints

### Referential Integrity

- All agent `depends_on` must reference existing agents (no dangling references)
- All skill `used_by` agents must exist
- All agent `references_scripts` must exist in repo

### Dependency Rules

- Circular dependencies detected and reported (no cycles allowed)
- Missing skill dependencies block agent restructuring
- Version-pinned skill copies allowed ONLY when versions differ

---

## Notes

All generated registries follow the JSON schema defined in `contracts/registry-schema.json`. Registries are machine-parseable and serve as the source of truth for agent and skill discovery, dependency tracking, and compliance validation.
