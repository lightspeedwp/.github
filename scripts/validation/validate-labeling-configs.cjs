#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { LABEL_PREFIXES, hasLabelPrefix } = require('./lib/label-families.cjs');

function fail(message) {
  console.error(`[validate-labeling-configs] ${message}`);
  process.exit(1);
}

function loadYaml(filePath) {
  try {
    return yaml.load(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    fail(`Failed to parse ${filePath}: ${error.message}`);
  }
}

function collectLabelNames(labels) {
  return new Set(
    labels
      .filter((item) => item && typeof item === 'object' && typeof item.name === 'string')
      .map((item) => item.name)
  );
}

function assertLabelConfig(labels) {
  const allowedPrefixes = LABEL_PREFIXES;

  if (!Array.isArray(labels)) {
    fail('.github/labels.yml must be an array');
  }
  labels.forEach((item, index) => {
    if (typeof item === 'string') return;
    if (!item || typeof item !== 'object' || typeof item.name !== 'string') {
      fail(`Invalid labels.yml entry at index ${index}`);
    }
    if (!hasLabelPrefix(item.name, allowedPrefixes)) {
      fail(
        `Label '${item.name}' must use a canonical family prefix (${allowedPrefixes.join(', ')})`
      );
    }
  });
}

function assertIssueTypeConfig(issueTypes) {
  if (!issueTypes || !Array.isArray(issueTypes.issue_types)) {
    fail('.github/issue-types.yml must include an issue_types array');
  }
  issueTypes.issue_types.forEach((item, index) => {
    if (!item || typeof item !== 'object') {
      fail(`Invalid issue type entry at index ${index}`);
    }
    if (typeof item.name !== 'string' || typeof item.label !== 'string') {
      fail(`Issue type at index ${index} must include name and label`);
    }
  });
}

function assertLabelerConfig(labeler) {
  if (!labeler || typeof labeler !== 'object' || Array.isArray(labeler)) {
    fail('.github/labeler.yml must be an object map');
  }

  for (const [label, rules] of Object.entries(labeler)) {
    // actions/labeler v5+ schema: label -> array of match objects. The
    // pinned v7 rejects anything else outright ("should be array of config
    // options"), so this validator does too. In particular the legacy
    // mapping form ({changed-files: {...}} directly under the label) is
    // rejected here (#3545).
    if (!Array.isArray(rules) || rules.length === 0) {
      fail(
        `Rule for '${label}' must be a non-empty array of rule objects (each must include 'changed-files', 'head-branch', 'all', or 'any')`
      );
    }
    const ruleList = rules;
    if (ruleList.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) {
      fail(`Rule for '${label}' must be an object or an array of objects`);
    }

    for (const rule of ruleList) {
      assertRuleObjectShape(label, rule);
    }
  }
}

// Match keys accepted by the pinned actions/labeler inside one rule object.
const ALLOWED_RULE_KEYS = ['changed-files', 'head-branch', 'all', 'any'];
const ALLOWED_CHANGED_FILES_KEYS = [
  'any-glob-to-any-file',
  'any-glob-to-all-files',
  'all-globs-to-any-file',
  'all-globs-to-all-files',
];

function assertRuleObjectShape(label, rule, location = 'rule') {
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
    fail(`Rule for '${label}' ${location} must be an object`);
  }

  for (const key of Object.keys(rule)) {
    if (!ALLOWED_RULE_KEYS.includes(key)) {
      fail(
        `Rule for '${label}' uses unknown match key '${key}' (allowed: ${ALLOWED_RULE_KEYS.join(', ')})`
      );
    }
  }

  const hasHeadBranch = Object.prototype.hasOwnProperty.call(rule, 'head-branch');
  const hasChangedFiles = Object.prototype.hasOwnProperty.call(rule, 'changed-files');
  const hasAll = Object.prototype.hasOwnProperty.call(rule, 'all');
  const hasAny = Object.prototype.hasOwnProperty.call(rule, 'any');

  if (!hasHeadBranch && !hasChangedFiles && !hasAll && !hasAny) {
    fail(
      `Rule for '${label}' ${location} must include 'head-branch', 'changed-files', 'all', or 'any'`
    );
  }

  if (hasHeadBranch) assertHeadBranchShape(label, rule);
  if (hasChangedFiles) assertChangedFilesShape(label, rule);

  for (const group of ['all', 'any']) {
    if (!Object.prototype.hasOwnProperty.call(rule, group)) continue;
    const members = rule[group];
    if (!Array.isArray(members) || members.length === 0) {
      fail(`Rule for '${label}' group '${group}' must be a non-empty array`);
    }
    members.forEach((member, index) => {
      assertRuleObjectShape(label, member, `${location}.${group}[${index}]`);
    });
  }
}

function assertChangedFilesShape(label, rule) {
  const value = rule['changed-files'];
  if (!Array.isArray(value) || value.length === 0) {
    fail(`Rule for '${label}' must use a non-empty list of changed-files matcher objects`);
  }

  value.forEach((matcher, matcherIndex) => {
    if (!matcher || typeof matcher !== 'object' || Array.isArray(matcher)) {
      fail(`Rule for '${label}' changed-files matcher ${matcherIndex} must be an object`);
    }

    const entries = Object.entries(matcher);
    if (entries.length === 0) {
      fail(`Rule for '${label}' changed-files matcher ${matcherIndex} must not be empty`);
    }

    for (const [key, globs] of entries) {
      if (!ALLOWED_CHANGED_FILES_KEYS.includes(key)) {
        fail(
          `Rule for '${label}' uses unknown changed-files matcher '${key}' (allowed: ${ALLOWED_CHANGED_FILES_KEYS.join(', ')})`
        );
      }
      if (
        !Array.isArray(globs) ||
        globs.length === 0 ||
        globs.some((g) => typeof g !== 'string' || g.length === 0)
      ) {
        fail(`Rule for '${label}' matcher '${key}' must list at least one glob string`);
      }
    }
  });
}

function assertHeadBranchShape(label, rule) {
  const value = rule['head-branch'];
  const list = Array.isArray(value) ? value : [value];
  if (list.length === 0 || list.some((p) => typeof p !== 'string' || p.length === 0)) {
    fail(`Rule for '${label}' must list at least one head-branch pattern`);
  }
}

function assertLabelerParity(labeler, labelNames) {
  const emittedLabels = Object.keys(labeler || {});
  const missingLabels = emittedLabels.filter((label) => !labelNames.has(label));

  if (missingLabels.length > 0) {
    fail(
      `.github/labeler.yml emits labels not defined in .github/labels.yml (${missingLabels.length}): ${missingLabels.join(', ')}`
    );
  }

  const routerOwnedLabels = emittedLabels.filter(
    (label) => label.startsWith('type:') || label.startsWith('priority:')
  );
  if (routerOwnedLabels.length > 0) {
    fail(
      '.github/labeler.yml must not declare type:* or priority:* labels; PR type and ' +
        `branch-priority defaults are owned by .github/branch-labels.yml and ` +
        `scripts/pr-template-router.js (${routerOwnedLabels.join(', ')})`
    );
  }
}

function assertBranchLabelsParity(branchLabels, labelNames) {
  if (!branchLabels || typeof branchLabels !== 'object' || Array.isArray(branchLabels)) {
    fail('.github/branch-labels.yml must be an object');
  }

  const mapping = branchLabels.branch_labels;
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) {
    fail('.github/branch-labels.yml must include a branch_labels object');
  }

  const branchTypes = Object.keys(mapping);
  if (branchTypes.length === 0) {
    fail('.github/branch-labels.yml branch_labels must not be empty');
  }

  for (const branchType of branchTypes) {
    const config = mapping[branchType];
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      fail(`branch_labels.${branchType} must be an object`);
    }
    const defaultLabels = config.default_labels;
    if (!Array.isArray(defaultLabels) || defaultLabels.length === 0) {
      fail(`branch_labels.${branchType}.default_labels must be a non-empty array`);
    }
    if (defaultLabels.some((label) => typeof label !== 'string' || label.length === 0)) {
      fail(`branch_labels.${branchType}.default_labels must contain non-empty label strings`);
    }
  }

  const bad = [];
  for (const [branchType, config] of Object.entries(mapping)) {
    for (const label of config.default_labels) {
      if (!labelNames.has(label)) {
        bad.push(`${branchType} -> ${label}`);
      }
    }
  }
  if (bad.length > 0) {
    fail(
      `.github/branch-labels.yml default_labels not defined in .github/labels.yml (${bad.length}): ${bad.join(', ')}`
    );
  }
}

function assertGovernancePolicy(policy) {
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
    fail('.github/label-governance-policy.yml must be an object');
  }

  const cleanup = policy.destructive_cleanup;
  if (!cleanup || typeof cleanup !== 'object' || Array.isArray(cleanup)) {
    fail('.github/label-governance-policy.yml must include destructive_cleanup object');
  }

  if (typeof cleanup.enabled !== 'boolean') {
    fail('destructive_cleanup.enabled must be a boolean');
  }

  if (
    cleanup.approved_orphan_labels !== undefined &&
    !Array.isArray(cleanup.approved_orphan_labels)
  ) {
    fail('destructive_cleanup.approved_orphan_labels must be an array');
  }

  if (cleanup.never_delete_labels !== undefined && !Array.isArray(cleanup.never_delete_labels)) {
    fail('destructive_cleanup.never_delete_labels must be an array');
  }
}

const root = process.cwd();
const labels = loadYaml(path.join(root, '.github/labels.yml'));
const issueTypes = loadYaml(path.join(root, '.github/issue-types.yml'));
const labeler = loadYaml(path.join(root, '.github/labeler.yml'));
const branchLabels = loadYaml(path.join(root, '.github/branch-labels.yml'));
const governancePolicy = loadYaml(path.join(root, '.github/label-governance-policy.yml'));

assertLabelConfig(labels);
assertIssueTypeConfig(issueTypes);
assertLabelerConfig(labeler);
assertLabelerParity(labeler, collectLabelNames(labels));
assertBranchLabelsParity(branchLabels, collectLabelNames(labels));
assertGovernancePolicy(governancePolicy);

console.log('[validate-labeling-configs] OK');
