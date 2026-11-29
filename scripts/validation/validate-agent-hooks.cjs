#!/usr/bin/env node

/**
 * Run validation hooks for canonical root agent profiles and registered plugins.
 *
 * Exit code 1 if any hook reports errors.
 *
 * @module scripts/validation/validate-agent-hooks
 */

const fs = require('fs');
const path = require('path');

const root = process.cwd();
const specValidator = require(path.join(root, 'hooks/agent-spec-validator'));
const security = require(path.join(root, 'hooks/agent-security-auditor'));
const pluginIntegrity = require(path.join(root, 'hooks/plugin-integrity-checker'));

let hadError = false;
const warnings = [];

function report(label, result) {
  for (const warning of result.warnings || []) warnings.push(`${label}: ${warning}`);
  if (!result.valid) {
    hadError = true;
    console.error(`❌ ${label}`);
    for (const error of result.errors) console.error(`   - ${error}`);
  } else {
    console.log(`✅ ${label}`);
  }
}

console.log('🔍 Running agent/plugin validation hooks\n');

const agentsDir = path.join(root, 'agents');
const profiles = fs.existsSync(agentsDir)
  ? fs
      .readdirSync(agentsDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.agent.md'))
      .map((entry) => entry.name)
      .sort()
  : [];

for (const profile of profiles) {
  const profilePath = path.join(agentsDir, profile);
  const slug = profile.replace(/\.agent\.md$/, '');
  const implementationPath = path.join(agentsDir, slug);

  report(`agent-spec-validator (${profile})`, specValidator.validate(profilePath));
  report(`agent-security-auditor (${profile})`, security.validate(profilePath));
  if (fs.existsSync(implementationPath) && fs.statSync(implementationPath).isDirectory()) {
    report(`agent-security-auditor (${slug}/)`, security.validate(implementationPath));
  }
}

const registryPath = path.join(root, 'plugins/PLUGIN_MANIFEST.json');
if (fs.existsSync(registryPath)) {
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  for (const plugin of registry.plugins || []) {
    const pluginPath = path.join(root, plugin.path);
    if (fs.existsSync(pluginPath)) {
      report(`plugin-integrity-checker (${plugin.path})`, pluginIntegrity.validate(pluginPath));
      report(`agent-security-auditor (${plugin.path})`, security.validate(pluginPath));
    }
  }
}

if (warnings.length > 0) {
  console.log('\nWarnings:');
  for (const warning of warnings) console.log(`  ⚠️  ${warning}`);
}

if (profiles.length === 0) console.log('\nNo canonical root agent profiles found.');

if (hadError) {
  console.error('\nAgent hook validation failed.');
  process.exit(1);
}
console.log('\nAgent hook validation passed.');
