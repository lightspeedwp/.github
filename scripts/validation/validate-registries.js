#!/usr/bin/env node

/**
 * Validate staged agent and skill registries against the current filesystem.
 *
 * Usage:
 *   node scripts/validation/validate-registries.js --check-freshness
 *
 * Registry content is read from Git's index, not the working tree. Expected
 * skill metadata comes from the existing SkillsRegistryGenerator; agent
 * metadata comes from canonical agents/*.agent.md profiles. Generated
 * timestamps and registry formatting are ignored when comparing documents.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { load } from 'js-yaml';
import { RegistryValidator } from './lib/registry-validator.js';
import SkillsRegistryGenerator from './lib/skills-registry-generator.js';
import skillsSpec from './lib/skills-spec.js';

const { splitFrontmatter } = skillsSpec;
const SCHEMA_PATH =
  '.github/specs/014-agents-restructure-consolidate/contracts/registry-schema.json';
const REGISTRY_STATUSES = new Set(['active', 'deprecated', 'in-restructure', 'needs-remediation']);
const LEGACY_SKILL_FIELDS = [
  'id',
  'name',
  'version',
  'location',
  'category',
  'type',
  'agentskills_compliant',
  'used_by',
];

function git(rootDir, args) {
  return execFileSync('git', args, {
    cwd: rootDir,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

function findGitRoot(rootDir) {
  return git(rootDir, ['rev-parse', '--show-toplevel']).trim();
}

/** Classify the registry paths owned by the pre-commit hook. */
export function classifyRegistry(file) {
  if (file === 'agents/registry.json') return { type: 'agents' };
  if (file === 'skills/registry.json') return { type: 'skills' };

  const agentMatch = /^agents\/([^/]+)\/registry\.json$/.exec(file);
  if (agentMatch) return { type: 'agent', id: agentMatch[1] };

  const categoryMatch = /^skills\/by-category\/([^/]+)\.json$/.exec(file);
  if (categoryMatch) return { type: 'category', category: categoryMatch[1] };

  const configuredCategoryMatch = /^skills\/([^/]+)\/registry\.json$/.exec(file);
  if (configuredCategoryMatch) {
    return { type: 'category', category: configuredCategoryMatch[1] };
  }

  return null;
}

function stagedRegistryFiles(rootDir) {
  const output = git(rootDir, [
    'diff',
    '--cached',
    '--name-only',
    '--diff-filter=AMT',
    '--no-renames',
    '-z',
  ]);
  return output.split('\0').filter((file) => file && classifyRegistry(file));
}

function readStagedRegistry(rootDir, file) {
  try {
    return git(rootDir, ['show', `:${file}`]);
  } catch (error) {
    throw new Error(
      `cannot read staged registry (it may be deleted or unmerged): ${error.message}`,
      { cause: error }
    );
  }
}

const REGISTRY_VERSION_FALLBACK = '1.0.0';

/**
 * Project an unrestricted canonical profile version onto the registry contract.
 * Legacy partial SemVer is padded; other values use the generators' fallback.
 */
function toRegistryVersion(value) {
  if (value === undefined || value === null || value === '') return REGISTRY_VERSION_FALLBACK;

  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.exec(
    String(value).trim()
  );
  if (!match) return REGISTRY_VERSION_FALLBACK;

  return `${match[1]}.${match[2] ?? '0'}.${match[3] ?? '0'}${match[4] ?? ''}${match[5] ?? ''}`;
}

function collectAgents(rootDir) {
  const agentsDir = path.join(rootDir, 'agents');
  if (!fs.existsSync(agentsDir)) {
    throw new Error('Canonical agent directory not found: agents/');
  }

  const comparableStatuses = new Set();
  const agents = fs
    .readdirSync(agentsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.agent.md'))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => {
      const file = `agents/${entry.name}`;
      const id = entry.name.slice(0, -'.agent.md'.length);
      const content = fs.readFileSync(path.join(rootDir, file), 'utf8');
      const split = splitFrontmatter(content);
      if (!split) throw new Error(`${file}: frontmatter not found`);

      const frontmatter = load(split.frontmatter);
      if (!frontmatter || frontmatter.file_type !== 'agent') {
        throw new Error(`${file}: file_type must be agent`);
      }
      if (typeof frontmatter.name !== 'string' || frontmatter.name.trim() === '') {
        throw new Error(`${file}: name must be a non-empty string`);
      }

      const dependencies = frontmatter.depends_on ?? [];
      if (
        !Array.isArray(dependencies) ||
        dependencies.some((dependency) => typeof dependency !== 'string')
      ) {
        throw new Error(`${file}: depends_on must be an array of agent IDs`);
      }

      const sourceStatus = frontmatter.status ?? (frontmatter.deprecated ? 'deprecated' : 'active');
      const statusComparable = REGISTRY_STATUSES.has(sourceStatus);
      if (statusComparable) comparableStatuses.add(id);

      return {
        id,
        name: frontmatter.name,
        version: toRegistryVersion(frontmatter.version),
        folder_path: `agents/${id}`,
        // Draft/experimental profile statuses have no equivalent in the registry
        // contract. Schema validation still applies; freshness ignores status only
        // for those profiles rather than inventing a lifecycle mapping.
        status: statusComparable ? sourceStatus : 'active',
        skills: [],
        depends_on: [...dependencies].sort(),
      };
    });

  return { agents, comparableStatuses };
}

function toLegacySkill(skill) {
  return Object.fromEntries(
    LEGACY_SKILL_FIELDS.filter((field) => Object.hasOwn(skill, field)).map((field) => [
      field,
      skill[field],
    ])
  );
}

function buildRegistryContext(rootDir, includeAgents) {
  const generator = new SkillsRegistryGenerator({ rootDir });
  const skills = generator.scanAllSkills();
  const { agents, comparableStatuses } = includeAgents
    ? collectAgents(rootDir)
    : { agents: [], comparableStatuses: new Set() };

  for (const agent of agents) {
    agent.skills = skills
      .filter((skill) => skill.location === agent.id)
      .map((skill) => skill.id)
      .sort();
  }

  return {
    agents,
    comparableStatuses,
    consolidatedSkills: generator.generateRegistry(skills),
    categorySkills: generator.generateCategoryRegistries(skills),
    legacySkills: skills.map(toLegacySkill),
  };
}

function expectedRegistry(registry, context) {
  switch (registry.type) {
    case 'skills':
      return context.consolidatedSkills;
    case 'category':
      if (!Object.hasOwn(context.categorySkills, registry.category)) {
        throw new Error(`no generated category registry exists for ${registry.category}`);
      }
      return context.categorySkills[registry.category];
    case 'agents':
      return { agents: context.agents, skills: context.legacySkills };
    case 'agent': {
      const agent = context.agents.find((candidate) => candidate.id === registry.id);
      if (!agent) {
        throw new Error(`canonical agent profile not found for ${registry.id}`);
      }
      return {
        // The shared contract has no per-agent branch, so per-agent registries
        // use its combined shape with one agent and that agent's local skills.
        agents: [agent],
        skills: context.legacySkills.filter((skill) => skill.location === registry.id),
      };
    }
    default:
      throw new Error(`unsupported registry type: ${registry.type}`);
  }
}

function compareById(a, b) {
  // Distinct skill records can share an id and location, so category breaks the tie.
  return (
    String(a.id).localeCompare(String(b.id)) ||
    String(a.location).localeCompare(String(b.location)) ||
    String(a.category).localeCompare(String(b.category))
  );
}

/** Normalise only representation differences; metadata changes remain visible. */
function comparableRegistry(document, comparableStatuses) {
  const comparable = JSON.parse(JSON.stringify(document));
  delete comparable.timestamp;

  if (Array.isArray(comparable.agents)) {
    comparable.agents = comparable.agents.map((agent) => {
      const normalised = {
        ...agent,
        skills: [...(agent.skills ?? [])].sort(),
        depends_on: [...(agent.depends_on ?? [])].sort(),
      };
      if (!comparableStatuses.has(agent.id)) delete normalised.status;
      return normalised;
    });
    comparable.agents.sort(compareById);
  }

  if (Array.isArray(comparable.skills)) comparable.skills.sort(compareById);
  return comparable;
}

/**
 * Check staged registries without modifying the index or working tree.
 * @returns {{rootDir: string, files: string[], errors: string[]}}
 */
export function validateFreshness(rootDir = process.cwd()) {
  const repositoryRoot = findGitRoot(rootDir);
  const files = stagedRegistryFiles(repositoryRoot);
  if (files.length === 0) return { rootDir: repositoryRoot, files, errors: [] };

  const schemaPath = path.join(repositoryRoot, SCHEMA_PATH);
  if (!fs.existsSync(schemaPath)) {
    throw new Error(`Registry schema not found: ${SCHEMA_PATH}`);
  }

  const registryValidator = new RegistryValidator({ rootDir: repositoryRoot });
  if (!registryValidator.schema) {
    throw new Error(`Registry schema is invalid: ${SCHEMA_PATH}`);
  }
  if (!registryValidator.validateFn) {
    throw new Error(`Registry schema could not be compiled: ${registryValidator.schemaError}`);
  }
  const includeAgents = files.some((file) => {
    const registry = classifyRegistry(file);
    return registry.type === 'agents' || registry.type === 'agent';
  });
  const context = buildRegistryContext(repositoryRoot, includeAgents);
  const errors = [];

  for (const file of files) {
    try {
      const registry = classifyRegistry(file);
      const document = JSON.parse(readStagedRegistry(repositoryRoot, file));
      const validation = registryValidator.validateObject(document, file);

      if (!validation.valid) {
        errors.push(...validation.errors.map((error) => `${file}: ${error}`));
        continue;
      }

      const expected = expectedRegistry(registry, context);
      const actualComparable = comparableRegistry(document, context.comparableStatuses);
      const expectedComparable = comparableRegistry(expected, context.comparableStatuses);
      if (!isDeepStrictEqual(actualComparable, expectedComparable)) {
        errors.push(
          `${file}: staged registry is stale; update it to match the current profiles and skills (expected content comes from agents/*.agent.md and skills/**/SKILL.md; no command writes it yet) and stage the result`
        );
      }
    } catch (error) {
      errors.push(`${file}: ${error.message}`);
    }
  }

  return { rootDir: repositoryRoot, files, errors };
}

function printUsage() {
  console.log('Usage: node scripts/validation/validate-registries.js --check-freshness');
  console.log('Validate staged registry JSON against the current filesystem.');
}

export function main(args = process.argv.slice(2)) {
  if (args.length === 1 && args[0] === '--help') {
    printUsage();
    return 0;
  }
  if (args.length !== 1 || args[0] !== '--check-freshness') {
    printUsage();
    return 2;
  }

  try {
    const result = validateFreshness();
    if (result.errors.length > 0) {
      console.error('Registry freshness validation failed:');
      for (const error of result.errors) console.error(`  - ${error}`);
      return 1;
    }

    if (result.files.length === 0) {
      console.log('No staged registry files to validate.');
    } else {
      console.log(`Registry freshness validation passed: ${result.files.length} file(s) checked.`);
    }
    return 0;
  } catch (error) {
    console.error(`Registry freshness validation could not run: ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = main();
}
