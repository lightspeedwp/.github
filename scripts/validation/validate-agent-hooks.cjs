#!/usr/bin/env node
/**
 * Agent Hooks Dispatcher
 *
 * Selects the applicable contract for each AGENT.md directory, then runs the
 * registered validation hooks across multi-provider agents, standalone root
 * profiles, implementation directories and registered plugins.
 *
 * Exit code 1 if any hook reports errors.
 *
 * @module scripts/validation/validate-agent-hooks
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

/** Discover every directory under an agent tree that contains AGENT.md. */
function findAgentDirs(baseDir) {
  const out = [];
  if (!fs.existsSync(baseDir)) return out;
  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    if (entries.some((entry) => entry.isFile() && entry.name === 'AGENT.md')) {
      out.push(path.resolve(dir));
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith('.')) {
        walk(path.join(dir, entry.name));
      }
    }
  };
  walk(baseDir);
  return out.sort();
}

/** Multi-provider contracts are selected by field presence, not field validity. */
function isMultiProviderAgent(frontmatter) {
  return Boolean(
    frontmatter &&
    typeof frontmatter === 'object' &&
    !Array.isArray(frontmatter) &&
    (Object.hasOwn(frontmatter, 'providers') || Object.hasOwn(frontmatter, 'capabilities'))
  );
}

/**
 * Read and classify an AGENT.md contract without executing its content.
 * Missing or malformed frontmatter fails closed.
 */
function readAgentContract(agentDir) {
  const agentMdPath = path.join(agentDir, 'AGENT.md');
  if (!fs.existsSync(agentMdPath)) {
    return { frontmatter: null, multiProvider: false, errors: ['AGENT.md not found'] };
  }

  const content = fs.readFileSync(agentMdPath, 'utf8');
  const normalised = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const match = normalised.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!match) {
    return { frontmatter: null, multiProvider: false, errors: ['No YAML frontmatter found'] };
  }

  try {
    const frontmatter = yaml.load(match[1]);
    if (!frontmatter || typeof frontmatter !== 'object' || Array.isArray(frontmatter)) {
      return {
        frontmatter: null,
        multiProvider: false,
        errors: ['YAML frontmatter must be a mapping'],
      };
    }
    return { frontmatter, multiProvider: isMultiProviderAgent(frontmatter), errors: [] };
  } catch (error) {
    return {
      frontmatter: null,
      multiProvider: false,
      errors: [`YAML parse error: ${error.message}`],
    };
  }
}

function isDirectory(target) {
  return fs.existsSync(target) && fs.statSync(target).isDirectory();
}

/**
 * True when a symlink component between `from` and `to` stops a recursive
 * directory walk from `from` reaching `to`. Only the relative path is checked,
 * so a symlinked checkout/temp root above `from` does not count.
 * @param {string} from Covering directory already selected for a recursive scan.
 * @param {string} to Candidate target below it.
 * @returns {boolean}
 */
function hasSymlinkBelow(from, to) {
  const relative = path.relative(from, to);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return true;
  let current = from;
  for (const segment of relative.split(path.sep)) {
    current = path.join(current, segment);
    try {
      if (fs.lstatSync(current).isSymbolicLink()) return true;
    } catch {
      return true;
    }
  }
  return false;
}

function isInside(child, parent) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** Deduplicate targets and remove paths already covered by a directory scan. */
function normaliseSecurityTargets(targets) {
  const unique = [...new Set(targets.map((target) => path.resolve(target)))].filter((target) =>
    fs.existsSync(target)
  );
  const directories = unique.filter(isDirectory).sort((a, b) => a.length - b.length);
  return unique
    .filter((target) => {
      const covering = directories.filter(
        (directory) => directory !== target && isInside(target, directory)
      );
      if (covering.length === 0) return true;
      // A directory walk does not follow symlinks, so keep the explicit target
      // only when every covering directory would be stopped by one.
      return covering.every((directory) => hasSymlinkBelow(directory, target));
    })
    .sort();
}

/** Collect AGENT.md directories, root profiles and their implementation folders. */
function findSecurityTargets(agentsDir, agentDirs = findAgentDirs(agentsDir)) {
  const targets = [...agentDirs];
  if (!fs.existsSync(agentsDir)) return normaliseSecurityTargets(targets);

  for (const entry of fs.readdirSync(agentsDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.agent.md')) continue;
    const profilePath = path.join(agentsDir, entry.name);
    const slug = entry.name.replace(/\.agent\.md$/, '');
    const implementationPath = path.join(agentsDir, slug);
    targets.push(profilePath);
    if (isDirectory(implementationPath)) targets.push(implementationPath);
  }
  return normaliseSecurityTargets(targets);
}

function run(root = process.cwd()) {
  const specValidator = require(path.join(root, 'hooks/agent-spec-validator'));
  const consistency = require(path.join(root, 'hooks/multi-provider-consistency-checker'));
  const security = require(path.join(root, 'hooks/agent-security-auditor'));
  const pluginIntegrity = require(path.join(root, 'hooks/plugin-integrity-checker'));

  let hadError = false;
  let multiProviderCount = 0;
  const warnings = [];
  const report = (label, result) => {
    for (const warning of result.warnings || []) warnings.push(`${label}: ${warning}`);
    if (!result.valid) {
      hadError = true;
      console.error(`❌ ${label}`);
      for (const error of result.errors) console.error(`   - ${error}`);
    } else {
      console.log(`✅ ${label}`);
    }
  };

  console.log('🔍 Running agent/plugin validation hooks\n');

  const agentsDir = path.join(root, 'agents');
  const agentDirs = findAgentDirs(agentsDir);
  const securityTargets = findSecurityTargets(agentsDir, agentDirs);

  for (const dir of agentDirs) {
    const rel = path.relative(root, dir);
    const contract = readAgentContract(dir);
    if (contract.errors.length) {
      report(`agent-contract (${rel})`, { valid: false, errors: contract.errors });
      continue;
    }
    if (contract.multiProvider) {
      multiProviderCount++;
      report(`agent-spec-validator (${rel})`, specValidator.validate(dir));
      report(`multi-provider-consistency-checker (${rel})`, consistency.validate(dir));
    }
  }

  const registryPath = path.join(root, 'plugins/PLUGIN_MANIFEST.json');
  if (fs.existsSync(registryPath)) {
    const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
    for (const plugin of registry.plugins || []) {
      const pluginPath = path.join(root, plugin.path);
      if (!fs.existsSync(pluginPath)) continue;
      report(`plugin-integrity-checker (${plugin.path})`, pluginIntegrity.validate(pluginPath));
      securityTargets.push(pluginPath);
    }
  }

  for (const target of normaliseSecurityTargets(securityTargets)) {
    report(`agent-security-auditor (${path.relative(root, target)})`, security.validate(target));
  }

  if (warnings.length) {
    console.log('\nWarnings:');
    for (const warning of warnings) console.log(`  ⚠️  ${warning}`);
  }

  if (!multiProviderCount) console.log('\nNo multi-provider agents found.');
  if (hadError) {
    console.error('\nAgent hook validation failed.');
    process.exitCode = 1;
  } else {
    console.log('\nAgent hook validation passed.');
  }

  return {
    hadError,
    multiProviderCount,
    securityTargets: normaliseSecurityTargets(securityTargets),
  };
}

if (require.main === module) run();

module.exports = {
  findAgentDirs,
  isMultiProviderAgent,
  readAgentContract,
  normaliseSecurityTargets,
  findSecurityTargets,
  run,
};
