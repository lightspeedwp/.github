/**
 * @jest-environment node
 */

/**
 * Label governance contracts for #3545.
 *
 * Proves, against the real configuration files (not reimplemented
 * constants), that the labelling pipeline converges instead of fighting:
 * canonical emitters, branch-mapping parity, labeler schema, deterministic
 * one-type reconciliation, idempotence and router/agent convergence.
 *
 * Fixtures mirror the #3525 incident (docs/ branch, tests/ change) and the
 * #3545 type:task + type:bug double-add.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const yaml = require('js-yaml');

const REPO_ROOT = path.resolve(__dirname, '../../..');

// The labelling sources import ESM-only @actions/* packages, which Jest
// cannot require on this Node version. Mock them virtually: every test
// below injects its own context and octokit, so the mocks only need to
// absorb logging/summary calls.
jest.mock(
  '@actions/core',
  () => ({
    info: jest.fn(),
    warning: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    startGroup: jest.fn(),
    endGroup: jest.fn(),
    setFailed: jest.fn(),
    getInput: jest.fn(() => ''),
    summary: { addRaw: jest.fn().mockReturnThis(), write: jest.fn() },
  }),
  { virtual: true }
);

jest.mock(
  '@actions/github',
  () => ({
    context: { repo: { owner: 'lightspeedwp', repo: '.github' }, payload: {} },
    getOctokit: jest.fn(() => {
      throw new Error('getOctokit must be injected in tests');
    }),
  }),
  { virtual: true }
);

function repoYaml(relativePath) {
  return yaml.load(fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8'));
}

function canonicalLabelSet() {
  return new Set(repoYaml('.github/labels.yml').map((l) => (typeof l === 'string' ? l : l.name)));
}

// ---------------------------------------------------------------------------
// Live-API mock: behaves like the issues labels endpoints against an
// in-memory label set, including 404 on removing an absent label.
// ---------------------------------------------------------------------------
function createMockOctokit(initialLabels, { nativeType = null } = {}) {
  const state = { labels: [...initialLabels] };
  const calls = { added: [], removed: [] };
  const octokit = {
    state,
    calls,
    rest: {
      issues: {
        get: async () => ({
          data: { type: nativeType ? { name: nativeType } : null },
        }),
        listLabelsOnIssue: async () => ({
          data: state.labels.map((name) => ({ name })),
        }),
        addLabels: async ({ labels }) => {
          for (const label of labels || []) {
            calls.added.push(label);
            if (!state.labels.includes(label)) state.labels.push(label);
          }
          return { data: [] };
        },
        removeLabel: async ({ name }) => {
          const index = state.labels.indexOf(name);
          if (index < 0) {
            const error = new Error('Label does not exist');
            error.status = 404;
            throw error;
          }
          calls.removed.push(name);
          state.labels.splice(index, 1);
          return {};
        },
      },
      pulls: {
        listFiles: async () => ({ data: [] }),
      },
    },
  };
  return octokit;
}

function issueContext({ title, body = '', labels = [], action = null }) {
  const payload = {
    issue: {
      number: 3545,
      title,
      body,
      labels: labels.map((name) => ({ name })),
    },
  };
  if (action) payload.action = action;
  return {
    repo: { owner: 'lightspeedwp', repo: '.github' },
    payload,
  };
}

function prContext({ branch, title, labels = [] }) {
  return {
    repo: { owner: 'lightspeedwp', repo: '.github' },
    payload: {
      pull_request: {
        number: 3525,
        title,
        body: 'body',
        head: { ref: branch },
        base: { ref: 'develop' },
        labels: labels.map((name) => ({ name })),
      },
    },
  };
}

function routeBranch(branchName, env = {}) {
  const result = spawnSync(
    'node',
    [path.join(REPO_ROOT, 'scripts/pr-template-router.js'), branchName],
    { encoding: 'utf8', env: { ...process.env, ...env } }
  );
  expect(result.status).toBe(0);
  return JSON.parse(result.stdout).default_labels;
}

describe('label governance contracts (#3545)', () => {
  let agent;
  let labelerUtils;
  let summaryFile;

  beforeAll(async () => {
    agent = await import('../labeling.agent.js');
    labelerUtils = await import('../includes/labeler-utils.js');
    summaryFile = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), 'label-contracts-')),
      'summary.md'
    );
    fs.writeFileSync(summaryFile, '');
    process.env.GITHUB_STEP_SUMMARY = summaryFile;
  });

  describe('canonical-label contract', () => {
    test('agent keyword map emits only canonical labels', () => {
      const canonical = canonicalLabelSet();
      const bad = Object.entries(agent.KEYWORD_TYPE_MAP).filter(
        ([, label]) => !canonical.has(label)
      );
      expect(bad).toEqual([]);
    });

    test('agent branch map emits only canonical labels', () => {
      const canonical = canonicalLabelSet();
      const bad = [...agent.loadBranchTypeMap().entries()].filter(
        ([, label]) => !canonical.has(label)
      );
      expect(bad).toEqual([]);
    });

    test('labeler.yml emits only canonical labels', () => {
      const canonical = canonicalLabelSet();
      const labeler = repoYaml('.github/labeler.yml');
      const bad = Object.keys(labeler).filter((l) => !canonical.has(l));
      expect(bad).toEqual([]);
    });

    test('branch-labels.yml default_labels are canonical', () => {
      const canonical = canonicalLabelSet();
      const mapping = repoYaml('.github/branch-labels.yml').branch_labels;
      const bad = [];
      for (const [branchType, config] of Object.entries(mapping)) {
        for (const label of config.default_labels || []) {
          if (!canonical.has(label)) bad.push(`${branchType} -> ${label}`);
        }
      }
      expect(bad).toEqual([]);
    });
  });

  describe('mapping parity contract', () => {
    test('agent branch mapping exactly covers the router configuration', () => {
      const mapping = repoYaml('.github/branch-labels.yml').branch_labels;
      const expected = Object.entries(mapping)
        .map(([branchType, config]) => [
          `${branchType}/`,
          (config.default_labels || []).find((label) => label.startsWith('type:')),
        ])
        .filter(([, typeLabel]) => typeLabel)
        .sort(([left], [right]) => left.localeCompare(right));
      const actual = [...agent.loadBranchTypeMap().entries()].sort(([left], [right]) =>
        left.localeCompare(right)
      );

      expect(actual).toEqual(expected);
      for (const [prefix, typeLabel] of actual) {
        expect(agent.detectTypeFromBranch(`${prefix}example`)).toBe(typeLabel);
      }
    });

    test('labeler leaves every PR type label to the router', () => {
      const labeler = repoYaml('.github/labeler.yml');
      const declaredTypes = Object.keys(labeler).filter((label) => label.startsWith('type:'));

      expect(declaredTypes).toEqual([]);
    });

    test('hotfix and accessibility priorities remain owned by the labeler', () => {
      const labeler = repoYaml('.github/labeler.yml');
      const patternsFor = (label) =>
        (labeler[label] || []).flatMap((rule) => rule['head-branch'] || []);

      expect(
        patternsFor('priority:critical').some((p) => new RegExp(p).test('hotfix/example'))
      ).toBe(true);
      expect(
        patternsFor('priority:critical').some((p) => new RegExp(p).test('security/example'))
      ).toBe(true);
      expect(
        patternsFor('priority:important').some((p) => new RegExp(p).test('a11y/example'))
      ).toBe(true);
    });
  });

  describe('workflow trigger contract', () => {
    test('PR router checks out both branch configuration files', () => {
      const workflow = fs.readFileSync(
        path.join(REPO_ROOT, '.github/workflows/pr-template-routing.yml'),
        'utf8'
      );

      expect(workflow).toMatch(/sparse-checkout:[\s\S]*\.github\/branch-types\.yml/);
      expect(workflow).toMatch(/sparse-checkout:[\s\S]*\.github\/branch-labels\.yml/);
    });

    test('labeling workflow observes native issue type transitions', () => {
      const workflow = fs.readFileSync(
        path.join(REPO_ROOT, '.github/workflows/labeling-unified.yml'),
        'utf8'
      );

      expect(workflow).toMatch(
        /issues:\s*\n\s*types:\s*\[[^\]]*\btyped\b[^\]]*\buntyped\b[^\]]*\]/s
      );
    });

    test('labeling workflow serializes actions for the same issue', () => {
      const workflow = fs.readFileSync(
        path.join(REPO_ROOT, '.github/workflows/labeling-unified.yml'),
        'utf8'
      );
      const groupLine = workflow.split('\n').find((line) => line.trim().startsWith('group:'));

      expect(groupLine).toBeDefined();
      expect(groupLine).toContain(
        'contains(fromJSON(\'["typed","untyped"]\'), github.event.action)'
      );
      expect(groupLine).toContain("'type-transition' || github.event.action");
      expect(groupLine).toContain('github.event.issue.number');
    });
  });

  describe('labeler schema contract', () => {
    function runValidatorWithLabeler(labelerObject, branchLabelsOverride) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labeler-schema-'));
      fs.mkdirSync(path.join(dir, '.github'), { recursive: true });
      for (const file of ['labels.yml', 'issue-types.yml', 'label-governance-policy.yml']) {
        fs.copyFileSync(path.join(REPO_ROOT, '.github', file), path.join(dir, '.github', file));
      }
      const branchLabelsPath = path.join(dir, '.github', 'branch-labels.yml');
      if (branchLabelsOverride === undefined) {
        fs.copyFileSync(path.join(REPO_ROOT, '.github', 'branch-labels.yml'), branchLabelsPath);
      } else {
        fs.writeFileSync(branchLabelsPath, yaml.dump(branchLabelsOverride));
      }
      fs.writeFileSync(path.join(dir, '.github', 'labeler.yml'), yaml.dump(labelerObject));
      return spawnSync(
        'node',
        [path.join(REPO_ROOT, 'scripts/validation/validate-labeling-configs.cjs')],
        { cwd: dir, encoding: 'utf8' }
      );
    }

    test('mapping-form changed-files fails validation', () => {
      const result = runValidatorWithLabeler({
        'area:testing': {
          'changed-files': { 'any-glob-to-any-file': ['tests/**/*'] },
        },
      });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toMatch(/changed-files/);
    });

    test('list-form changed-files passes validation', () => {
      const result = runValidatorWithLabeler({
        'area:testing': [{ 'changed-files': [{ 'any-glob-to-any-file': ['tests/**/*'] }] }],
      });
      expect(result.status).toBe(0);
    });

    test('all and any groups pass validation with valid members', () => {
      const result = runValidatorWithLabeler({
        'area:testing': [
          {
            all: [
              { 'head-branch': ['^test/.*'] },
              { 'changed-files': [{ 'any-glob-to-any-file': ['tests/**/*'] }] },
            ],
          },
        ],
        'area:documentation': [
          {
            any: [
              { 'head-branch': ['^docs/.*'] },
              { 'changed-files': [{ 'any-glob-to-any-file': ['docs/**/*'] }] },
            ],
          },
        ],
      });
      expect(result.status).toBe(0);
    });

    test('invalid all or any members fail validation', () => {
      const result = runValidatorWithLabeler({
        'area:testing': [{ all: [{ 'head-branch': [] }] }],
      });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toMatch(/head-branch/);
    });

    test('repository changed-files rules use the action list form', () => {
      const labeler = repoYaml('.github/labeler.yml');
      const invalid = [];
      for (const [label, rules] of Object.entries(labeler)) {
        for (const rule of rules) {
          if (rule['changed-files'] && !Array.isArray(rule['changed-files'])) {
            invalid.push(label);
          }
        }
      }
      expect(invalid).toEqual([]);
    });

    test('unknown matcher key fails validation', () => {
      const result = runValidatorWithLabeler({
        'area:testing': [{ 'changed-files': [{ 'fuzzy-glob': ['tests/**/*'] }] }],
      });
      expect(result.status).not.toBe(0);
    });

    test.each([
      ['missing branch_labels', {}],
      ['sequence branch_labels', { branch_labels: [] }],
      ['empty branch_labels', { branch_labels: {} }],
      ['missing default_labels', { branch_labels: { fix: { area_keywords: [] } } }],
    ])('branch-label config rejects %s', (_name, branchLabels) => {
      const result = runValidatorWithLabeler({}, branchLabels);
      expect(result.status).not.toBe(0);
      expect(result.stderr).toMatch(/branch_labels|default_labels/);
    });

    test('branch-label config accepts a canonical default mapping', () => {
      const result = runValidatorWithLabeler(
        {},
        { branch_labels: { fix: { default_labels: ['type:bug'] } } }
      );
      expect(result.status).toBe(0);
    });

    test('labeler rejects router-owned type labels', () => {
      const result = runValidatorWithLabeler({
        'type:bug': [{ 'head-branch': ['^fix/.*'] }],
      });

      expect(result.status).not.toBe(0);
      expect(result.stderr).toMatch(/must not declare type:\* labels/);
    });
  });

  describe('labeler-utils semantics (v5+ array form)', () => {
    const prCtx = (branch) => ({
      payload: { pull_request: { head: { ref: branch }, number: 1 } },
      ref: 'refs/heads/develop',
    });

    test('array-form file rule matches', () => {
      const rules = {
        'area:testing': [{ 'changed-files': [{ 'any-glob-to-any-file': ['tests/**/*'] }] }],
      };
      expect(
        labelerUtils.determineLabelsFromRules(prCtx('docs/something'), rules, [
          'tests/js/a.test.js',
        ])
      ).toEqual(['area:testing']);
    });

    test('file matcher arrays apply area labels from changed files', () => {
      const rules = {
        'area:ci': [
          {
            'changed-files': [{ 'any-glob-to-any-file': ['.github/workflows/**', 'ci/**/*'] }],
          },
        ],
      };
      expect(
        labelerUtils.determineLabelsFromRules(prCtx('ci/update'), rules, [
          '.github/workflows/tests.yml',
        ])
      ).toEqual(['area:ci']);
    });

    test('array-form objects AND together', () => {
      const rules = {
        'area:testing': [
          { 'head-branch': ['^docs/.*'] },
          { 'changed-files': [{ 'any-glob-to-any-file': ['tests/**/*'] }] },
        ],
      };
      expect(labelerUtils.determineLabelsFromRules(prCtx('docs/x'), rules, ['src/a.js'])).toEqual(
        []
      );
      expect(labelerUtils.determineLabelsFromRules(prCtx('docs/x'), rules, ['tests/a.js'])).toEqual(
        ['area:testing']
      );
    });

    test('all group requires every nested rule to match', () => {
      const rules = {
        'area:testing': [
          {
            all: [
              { 'head-branch': ['^test/.*'] },
              { 'changed-files': [{ 'any-glob-to-any-file': ['tests/**/*'] }] },
            ],
          },
        ],
      };
      expect(
        labelerUtils.determineLabelsFromRules(prCtx('test/contracts'), rules, ['tests/a.js'])
      ).toEqual(['area:testing']);
      expect(
        labelerUtils.determineLabelsFromRules(prCtx('docs/contracts'), rules, ['tests/a.js'])
      ).toEqual([]);
    });

    test('any group matches when one nested rule matches', () => {
      const rules = {
        'area:docs': [
          {
            any: [
              { 'head-branch': ['^docs/.*'] },
              { 'changed-files': [{ 'any-glob-to-any-file': ['docs/**/*'] }] },
            ],
          },
        ],
      };
      expect(
        labelerUtils.determineLabelsFromRules(prCtx('feature/contracts'), rules, ['docs/a.md'])
      ).toEqual(['area:docs']);
      expect(
        labelerUtils.determineLabelsFromRules(prCtx('feature/contracts'), rules, ['src/a.js'])
      ).toEqual([]);
    });

    test('all-globs-to-all-files requires every changed file to match', () => {
      const rules = {
        'area:testing': [
          {
            'changed-files': [{ 'all-globs-to-all-files': ['**/*.js', '**/*.test.js'] }],
          },
        ],
      };
      expect(
        labelerUtils.determineLabelsFromRules(prCtx('test/contracts'), rules, [
          'src/a.js',
          'tests/a.test.js',
        ])
      ).toEqual([]);
    });

    test('matchers OR within one object', () => {
      const rules = {
        'type:docs': [{ 'head-branch': ['^docs/.*', '^doc/.*'] }],
      };
      expect(labelerUtils.determineLabelsFromRules(prCtx('doc/y'), rules, [])).toEqual([
        'type:docs',
      ]);
    });

    test('mapping-form changed-files does not match', () => {
      const rules = {
        'area:testing': {
          'changed-files': { 'any-glob-to-any-file': ['tests/**/*'] },
        },
      };
      expect(
        labelerUtils.determineLabelsFromRules(prCtx('docs/y'), rules, ['tests/a.test.js'])
      ).toEqual([]);
    });

    test('skipFamilies suppresses caller-owned families', async () => {
      const added = [];
      const octokit = {
        rest: {
          issues: {
            addLabels: async ({ labels }) => {
              added.push(...labels);
              return {};
            },
          },
          pulls: { listFiles: async () => ({ data: [] }) },
        },
      };
      const applied = await labelerUtils.applyLabelerRules({
        github: octokit,
        context: {
          ...prCtx('docs/y'),
          repo: { owner: 'o', repo: 'r' },
        },
        labelerRules: {
          'type:docs': [{ 'head-branch': ['^docs/.*'] }],
        },
        currentLabels: [],
        dryRun: false,
        skipFamilies: ['type:'],
      });
      expect(applied).toEqual([]);
      expect(added).toEqual([]);
    });
  });

  describe('one-type reconciliation (#3545 regression)', () => {
    test('empty issue with fix: title gets exactly type:bug, never task+bug', async () => {
      const octokit = createMockOctokit([]);
      const report = await agent.runLabelingAgent({
        context: issueContext({ title: 'fix: labeling fights over PR labels' }),
        github: octokit,
        dryRun: false,
      });
      const types = octokit.state.labels.filter((l) => l.startsWith('type:'));
      expect(types).toEqual(['type:bug']);
      expect(report.errors).toEqual([]);
    });

    test('native issue type wins over conflicting content and defaults', async () => {
      const octokit = createMockOctokit([], { nativeType: 'Chore' });
      const report = await agent.runLabelingAgent({
        context: issueContext({ title: 'fix: this looks like a bug', body: 'issue details' }),
        github: octokit,
        dryRun: false,
      });
      expect(octokit.state.labels.filter((l) => l.startsWith('type:'))).toEqual(['type:chore']);
      expect(octokit.calls.added).not.toContain('type:bug');
      expect(octokit.calls.added).not.toContain('type:task');
      expect(report.rulesApplied).toContain('Native issue type: type:chore');
    });

    test('unmapped native issue type clears stale types and suppresses fallback', async () => {
      const octokit = createMockOctokit(['type:bug'], { nativeType: 'FutureType' });
      const report = await agent.runLabelingAgent({
        context: issueContext({ title: 'fix: this is a bug', labels: ['type:bug'] }),
        github: octokit,
        dryRun: false,
      });

      expect(octokit.state.labels.filter((label) => label.startsWith('type:'))).toEqual([]);
      expect(octokit.calls.removed).toContain('type:bug');
      expect(octokit.calls.added).not.toContain('type:bug');
      expect(octokit.calls.added).not.toContain('type:task');
      expect(report.errors).toEqual([]);
    });

    test('native issue type replaces a stale conflicting live label', async () => {
      const octokit = createMockOctokit(['type:bug'], { nativeType: 'Chore' });
      await agent.runLabelingAgent({
        context: issueContext({ title: 'fix: stale payload', labels: ['type:bug'] }),
        github: octokit,
        dryRun: false,
      });
      expect(octokit.state.labels.filter((l) => l.startsWith('type:'))).toEqual(['type:chore']);
      expect(octokit.calls.removed).toContain('type:bug');
    });

    test('untyped issue clears the stale native type before content fallback', async () => {
      const octokit = createMockOctokit(['type:docs']);
      const report = await agent.runLabelingAgent({
        context: issueContext({
          title: 'fix: untyped issue needs a fresh type',
          labels: ['type:docs'],
          action: 'untyped',
        }),
        github: octokit,
        dryRun: false,
      });

      expect(octokit.state.labels.filter((label) => label.startsWith('type:'))).toEqual([
        'type:bug',
      ]);
      expect(octokit.calls.removed).toContain('type:docs');
      expect(report.rulesApplied).toContain('Content-based type detection: type:bug');
    });

    test('untyped run revalidates a concurrently assigned native type', async () => {
      const octokit = createMockOctokit(['type:docs']);
      let lookups = 0;
      octokit.rest.issues.get = async () => {
        lookups += 1;
        return { data: { type: lookups === 1 ? null : { name: 'Chore' } } };
      };

      const report = await agent.runLabelingAgent({
        context: issueContext({
          title: 'fix: concurrent native type assignment',
          labels: ['type:docs'],
          action: 'untyped',
        }),
        github: octokit,
        dryRun: false,
      });

      expect(octokit.state.labels.filter((label) => label.startsWith('type:'))).toEqual([
        'type:chore',
      ]);
      expect(report.rulesApplied).toContain('Native issue type: type:chore');
      expect(report.rulesApplied).not.toContain(
        'Cleared stale type label after native type removal: type:docs'
      );
    });

    test('untyped revalidation failure clears stale type without fallback', async () => {
      const octokit = createMockOctokit(['type:docs']);
      let lookups = 0;
      octokit.rest.issues.get = async () => {
        lookups += 1;
        if (lookups === 1) return { data: { type: null } };
        throw new Error('native revalidation unavailable');
      };

      const report = await agent.runLabelingAgent({
        context: issueContext({
          title: 'fix: untyped revalidation failure',
          labels: ['type:docs'],
          action: 'untyped',
        }),
        github: octokit,
        dryRun: false,
      });

      expect(octokit.state.labels.filter((label) => label.startsWith('type:'))).toEqual([]);
      expect(octokit.calls.removed).toContain('type:docs');
      expect(octokit.calls.added).not.toContain('type:bug');
      expect(octokit.calls.added).not.toContain('type:task');
      expect(
        report.errors.some((error) => error.includes('Native issue type revalidation error'))
      ).toBe(true);
    });

    test('native type write failure is contained and does not add a default', async () => {
      const octokit = createMockOctokit([], { nativeType: 'Chore' });
      const addLabels = octokit.rest.issues.addLabels;
      octokit.rest.issues.addLabels = async (params) => {
        if (params.labels.includes('type:chore')) throw new Error('temporary write failure');
        return addLabels(params);
      };
      const report = await agent.runLabelingAgent({
        context: issueContext({ title: 'Tidy labels' }),
        github: octokit,
        dryRun: false,
      });
      expect(report.errors.some((error) => error.includes('Native type label error'))).toBe(true);
      expect(octokit.calls.added).not.toContain('type:task');
    });

    test('native lookup failure suppresses content and default type writes', async () => {
      const octokit = createMockOctokit([]);
      octokit.rest.issues.get = async () => {
        throw new Error('native lookup unavailable');
      };
      const report = await agent.runLabelingAgent({
        context: issueContext({ title: 'fix: content fallback must not run' }),
        github: octokit,
        dryRun: false,
      });
      expect(octokit.state.labels.filter((label) => label.startsWith('type:'))).toEqual([]);
      expect(octokit.calls.added).not.toContain('type:bug');
      expect(octokit.calls.added).not.toContain('type:task');
      expect(report.errors.some((error) => error.includes('Native issue type lookup error'))).toBe(
        true
      );
    });

    test('whole-word fallback does not classify substrings', () => {
      expect(agent.detectIssueTypeFromContent('decision', '')).toBeNull();
      expect(agent.detectIssueTypeFromContent('specific', '')).toBeNull();
      expect(agent.detectIssueTypeFromContent('prefix', '')).toBeNull();
      expect(agent.detectIssueTypeFromContent('fix: deliberate', '')).toBe('type:bug');
      expect(agent.detectIssueTypeFromContent('', 'fix:123')).toBe('type:bug');
    });

    test('issue-closing boilerplate does not imply a bug', () => {
      expect(agent.detectIssueTypeFromContent('', 'Closes #123')).toBeNull();
      expect(agent.detectIssueTypeFromContent('', 'Fixes #123')).toBeNull();
    });

    test('explicit title prefixes take precedence over keyword order', () => {
      expect(agent.detectIssueTypeFromContent('feat: improve error messages', '')).toBe(
        'type:feature'
      );
      expect(agent.detectIssueTypeFromContent('docs: document test fixtures', '')).toBe(
        'type:docs'
      );
      expect(agent.detectIssueTypeFromContent('fix(core): correct parser', '')).toBe('type:bug');
    });

    test('live type suppresses content double-add on stale payload', async () => {
      // Payload predates the router; live API already has the type.
      const octokit = createMockOctokit(['type:docs']);
      const report = await agent.runLabelingAgent({
        context: issueContext({ title: 'fix: something', labels: [] }),
        github: octokit,
        dryRun: false,
      });
      expect(octokit.state.labels.filter((l) => l.startsWith('type:'))).toEqual(['type:docs']);
      expect(report.errors).toEqual([]);
    });

    test('duplicate live types resolve deterministically, no 404 abort', async () => {
      const octokit = createMockOctokit(['type:docs', 'type:documentation']);
      const report = await agent.runLabelingAgent({
        context: prContext({ branch: 'docs/x', title: 'docs: x', labels: [] }),
        github: octokit,
        dryRun: false,
      });
      // type:documentation is non-canonical (standardized away); exactly
      // one canonical type remains and no error was recorded.
      expect(octokit.state.labels.filter((l) => l.startsWith('type:'))).toEqual(['type:docs']);
      expect(report.errors.filter((e) => /does not exist|404/.test(e))).toEqual([]);
    });

    test('duplicate priority labels keep the highest severity', async () => {
      const octokit = createMockOctokit([
        'status:needs-triage',
        'type:bug',
        'priority:low',
        'priority:critical',
      ]);
      const report = await agent.runLabelingAgent({
        context: issueContext({ title: 'fix: priority reconciliation' }),
        github: octokit,
        dryRun: false,
      });

      expect(octokit.state.labels.filter((label) => label.startsWith('priority:'))).toEqual([
        'priority:critical',
      ]);
      expect(report.errors).toEqual([]);
    });

    test('preserves unmapped labels unless removal is explicitly enabled', async () => {
      const keptOctokit = createMockOctokit(['area:external']);
      const kept = await agent.standardizeLabelsOnItem(
        keptOctokit,
        'o',
        'r',
        1,
        ['area:external'],
        new Set(['type:bug']),
        {},
        false,
        () => {}
      );
      expect(kept).toEqual({ migrated: [], removed: [], kept: ['area:external'] });
      expect(keptOctokit.calls.added).toEqual([]);
      expect(keptOctokit.calls.removed).toEqual([]);

      const removedOctokit = createMockOctokit(['area:external']);
      const removed = await agent.standardizeLabelsOnItem(
        removedOctokit,
        'o',
        'r',
        1,
        ['area:external'],
        new Set(['type:bug']),
        {},
        false,
        () => {},
        true
      );
      expect(removed).toEqual({ migrated: [], removed: ['area:external'], kept: [] });
      expect(removedOctokit.calls.removed).toEqual(['area:external']);
    });

    test('honours DRY_RUN=true without an explicit option', async () => {
      const previousDryRun = process.env.DRY_RUN;
      process.env.DRY_RUN = 'true';
      try {
        const octokit = createMockOctokit([]);
        const report = await agent.runLabelingAgent({
          context: issueContext({ title: 'fix: dry-run safety' }),
          github: octokit,
        });
        expect(octokit.calls.added).toEqual([]);
        expect(octokit.calls.removed).toEqual([]);
        expect(report.success).toBe(true);
      } finally {
        if (previousDryRun === undefined) {
          delete process.env.DRY_RUN;
        } else {
          process.env.DRY_RUN = previousDryRun;
        }
      }
    });

    test('dry-run reports planned defaults without writing them', async () => {
      const octokit = createMockOctokit([]);
      const report = await agent.runLabelingAgent({
        context: issueContext({ title: 'Coordinate rollout' }),
        github: octokit,
        dryRun: true,
      });

      expect(octokit.calls.added).toEqual([]);
      expect(octokit.calls.removed).toEqual([]);
      expect(report.added).toEqual(
        expect.arrayContaining(['status:needs-triage', 'priority:normal', 'type:task'])
      );
    });

    test('dry-run reports stale type removal for a native-type replacement', async () => {
      const octokit = createMockOctokit(['type:bug'], { nativeType: 'Chore' });
      const report = await agent.runLabelingAgent({
        context: issueContext({ title: 'Coordinate rollout' }),
        github: octokit,
        dryRun: true,
      });

      expect(octokit.calls.added).toEqual([]);
      expect(octokit.calls.removed).toEqual([]);
      expect(report.added).toContain('type:chore');
      expect(report.removed).toContain('type:bug');
    });

    test('does not report a default status as added when its write and refresh fail', async () => {
      const octokit = createMockOctokit([]);
      const addLabels = octokit.rest.issues.addLabels;
      let reads = 0;
      octokit.rest.issues.addLabels = async (args) => {
        if (args.labels.includes('status:needs-triage')) {
          throw new Error('status write failed');
        }
        return addLabels(args);
      };
      octokit.rest.issues.listLabelsOnIssue = async () => {
        reads += 1;
        if (reads === 1) return { data: [] };
        throw new Error('label refresh unavailable');
      };

      const report = await agent.runLabelingAgent({
        context: issueContext({ title: 'Coordinate rollout' }),
        github: octokit,
        dryRun: false,
      });

      expect(report.added).not.toContain('status:needs-triage');
      expect(report.added).toEqual(expect.arrayContaining(['priority:normal', 'type:task']));
      expect(report.errors).toEqual(
        expect.arrayContaining([expect.stringContaining('Default status error')])
      );
    });

    test('reports a failed default type write instead of marking it added', async () => {
      const octokit = createMockOctokit([]);
      const throwing = {
        ...octokit,
        rest: {
          ...octokit.rest,
          issues: {
            ...octokit.rest.issues,
            addLabels: async ({ labels }) => {
              if (labels.includes('type:task')) {
                throw new Error('type write failed');
              }
              return octokit.rest.issues.addLabels({ labels });
            },
          },
        },
      };

      const report = await agent.runLabelingAgent({
        context: issueContext({ title: 'Uncategorised request' }),
        github: throwing,
        dryRun: false,
      });

      expect(octokit.state.labels).not.toContain('type:task');
      expect(report.added).not.toContain('type:task');
      expect(report.errors).toEqual(
        expect.arrayContaining([expect.stringContaining('Default type error')])
      );
    });

    test('absent-label removal is harmless', async () => {
      const calls = [];
      const octokit = createMockOctokit([]);
      const throwing = {
        ...octokit,
        rest: {
          ...octokit.rest,
          issues: {
            ...octokit.rest.issues,
            removeLabel: async ({ name }) => {
              calls.push(name);
              const error = new Error('Label does not exist');
              error.status = 404;
              throw error;
            },
          },
        },
      };
      await expect(agent.removeLabelSafe(throwing, 'o', 'r', 1, 'type:ghost')).resolves.toBe(false);
      expect(calls).toEqual(['type:ghost']);
    });

    test('rerun with unchanged inputs mutates nothing (idempotent)', async () => {
      const first = createMockOctokit([]);
      await agent.runLabelingAgent({
        context: issueContext({ title: 'fix: something' }),
        github: first,
        dryRun: false,
      });
      const second = createMockOctokit([...first.state.labels]);
      await agent.runLabelingAgent({
        context: issueContext({
          title: 'fix: something',
          labels: [...first.state.labels],
        }),
        github: second,
        dryRun: false,
      });
      expect(second.calls.added).toEqual([]);
      expect(second.calls.removed).toEqual([]);
    });
  });

  describe('router/agent convergence (#3525 case)', () => {
    test('docs/ PR converges to type:docs regardless of order', async () => {
      // Router-first: router applied type:docs, agent must keep exactly it.
      const routerFirst = createMockOctokit(routeBranch('docs/spec-x'));
      const report = await agent.runLabelingAgent({
        context: prContext({
          branch: 'docs/spec-x',
          title: 'docs: x',
          labels: [...routerFirst.state.labels],
        }),
        github: routerFirst,
        dryRun: false,
      });
      expect(routerFirst.state.labels.filter((l) => l.startsWith('type:'))).toEqual(['type:docs']);
      expect(report.errors).toEqual([]);

      // Agent-first: the agent must not write PR types at all (router
      // owns them); the router result applied afterwards is the final
      // state, identical to the router-first order.
      const agentFirst = createMockOctokit([]);
      await agent.runLabelingAgent({
        context: prContext({ branch: 'docs/spec-x', title: 'docs: x' }),
        github: agentFirst,
        dryRun: false,
      });
      expect(agentFirst.state.labels.filter((l) => l.startsWith('type:'))).toEqual([]);
      expect(routeBranch('docs/spec-x')).toContain('type:docs');
      // The release agent's develop -> main promotion has no `type/` prefix.
      expect(routeBranch('develop', { BASE_REF: 'main', HEAD_REPO: 'o/r', REPO: 'o/r' })).toContain(
        'type:release'
      );
      // A fork PR from a branch named develop is not the promotion: no
      // release routing (and no release-template changelog gate).
      const fork = spawnSync(
        'node',
        [path.join(REPO_ROOT, 'scripts/pr-template-router.js'), 'develop'],
        {
          encoding: 'utf8',
          env: { ...process.env, BASE_REF: 'main', HEAD_REPO: 'fork/r', REPO: 'o/r' },
        }
      );
      expect(fork.status).not.toBe(0);
    });

    test('routing workflow applies type labels only, not scope areas', () => {
      // Regression for the area:testing ping-pong: the workflow must
      // apply .default_labels (type:*) while area:* stays owned by
      // actions/labeler. 'spec' in the scope must not reach GitHub.
      const workflow = fs.readFileSync(
        path.join(REPO_ROOT, '.github/workflows/pr-template-routing.yml'),
        'utf8'
      );
      expect(workflow).toContain('.default_labels | map(select');
      expect(workflow).not.toContain('.all_labels | join');
      expect(routeBranch('docs/claude-cloud-environment-spec')).toContain('type:docs');
    });
  });

  describe('area ownership contract', () => {
    test('router defaults contain no area labels', () => {
      const mapping = repoYaml('.github/branch-labels.yml').branch_labels;
      const areaDefaults = Object.entries(mapping).flatMap(([branchType, config]) =>
        (config.default_labels || [])
          .filter((label) => label.startsWith('area:'))
          .map((label) => `${branchType}:${label}`)
      );
      expect(areaDefaults).toEqual([]);
    });

    test('ci, build and audit branches leave area ownership to the file labeler', () => {
      for (const branch of ['ci/update', 'build/bundle', 'audit/labels']) {
        expect(routeBranch(branch).some((label) => label.startsWith('area:'))).toBe(false);
      }
      const rules = repoYaml('.github/labeler.yml');
      expect(
        labelerUtils.determineLabelsFromRules(
          {
            payload: { pull_request: { head: { ref: 'ci/update' }, number: 1 } },
            ref: 'refs/heads/develop',
          },
          rules,
          ['.github/workflows/tests.yml']
        )
      ).toContain('area:ci');
    });

    test('router applies only type defaults', () => {
      const workflow = fs.readFileSync(
        path.join(REPO_ROOT, '.github/workflows/pr-template-routing.yml'),
        'utf8'
      );
      expect(workflow).toMatch(/map\(select\(startswith\("type:"\)\)/);
    });

    test('labeler does not declare router-owned types or agent-owned status defaults', () => {
      // The workflow runs the labeler with sync-labels: true, which removes a declared
      // label whenever its rule stops matching. Type labels belong to the router and
      // status/fallback priority defaults belong to the agent; branch priorities and
      // file-derived area/lang labels remain labeler-owned.
      const declared = Object.keys(repoYaml('.github/labeler.yml'));
      expect(declared.filter((label) => label.startsWith('type:'))).toEqual([]);
      expect(declared).not.toContain('status:needs-review');
      expect(declared).not.toContain('priority:normal');
      const workflow = fs.readFileSync(
        path.join(REPO_ROOT, '.github/workflows/labeling-unified.yml'),
        'utf8'
      );
      expect(workflow).toMatch(/sync-labels:\s*true/);
    });

    test('the metrics pull request keeps area:ci under the labeler', () => {
      // branch-validation-metrics-aggregator.yml applies area:ci; the labeler must agree.
      const aggregator = fs.readFileSync(
        path.join(REPO_ROOT, '.github/workflows/branch-validation-metrics-aggregator.yml'),
        'utf8'
      );
      expect(aggregator).toMatch(/labels: \|[\s\S]*?area:ci/);
      expect(
        labelerUtils.determineLabelsFromRules(
          {
            payload: {
              pull_request: { head: { ref: 'chore/branch-validation-metrics' }, number: 1 },
            },
            ref: 'refs/heads/develop',
          },
          repoYaml('.github/labeler.yml'),
          [
            '.github/reports/branch-validation/metrics-summary.json',
            'metrics-artifacts/20261006-100006-37446785349.json',
          ]
        )
      ).toContain('area:ci');
    });
  });

  describe('workflow-created pull request labels', () => {
    test('documentation.yml sets no type label, so the branch prefix decides the single type', () => {
      const workflow = fs.readFileSync(
        path.join(REPO_ROOT, '.github/workflows/documentation.yml'),
        'utf8'
      );
      const blocks = [...workflow.matchAll(/^\s+labels: \|\n((?:\s+[\w:-]+\n)+)/gm)];
      expect(blocks).toHaveLength(2);
      for (const [, block] of blocks) {
        const labels = block
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
        expect(labels).toContain('area:documentation');
        expect(labels.filter((label) => label.startsWith('type:'))).toEqual([]);
      }
    });
  });

  describe('template-frontmatter contract', () => {
    function runGuardrail() {
      return spawnSync(
        'node',
        [
          path.join(REPO_ROOT, 'scripts/validation/validate-labels-before-creation.cjs'),
          '--scan-templates',
        ],
        { cwd: REPO_ROOT, encoding: 'utf8' }
      );
    }

    test('current templates pass (grandfathered violations warn only)', () => {
      const result = runGuardrail();
      expect(result.status).toBe(0);
      expect(result.stdout).toMatch(/pr_docs\.md/);
    });

    test('ignores labels in template body outside frontmatter', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'template-frontmatter-'));
      const templatesDir = path.join(dir, '.github/PULL_REQUEST_TEMPLATE');
      fs.mkdirSync(templatesDir, { recursive: true });
      fs.copyFileSync(
        path.join(REPO_ROOT, '.github/labels.yml'),
        path.join(dir, '.github/labels.yml')
      );
      fs.writeFileSync(
        path.join(templatesDir, 'pr_body.md'),
        '---\nlabels:\n  - type:bug\n---\n# Body\nlabels: ["type:bogus"]\n'
      );
      const result = spawnSync(
        'node',
        [
          path.join(REPO_ROOT, 'scripts/validation/validate-labels-before-creation.cjs'),
          '--scan-templates',
          '--templates-dir',
          templatesDir,
          '--canonical-file',
          path.join(dir, '.github/labels.yml'),
        ],
        { encoding: 'utf8' }
      );
      expect(result.status).toBe(0);
    });

    test('malformed frontmatter fails the gate', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'template-malformed-'));
      const templatesDir = path.join(dir, '.github/PULL_REQUEST_TEMPLATE');
      fs.mkdirSync(templatesDir, { recursive: true });
      fs.copyFileSync(
        path.join(REPO_ROOT, '.github/labels.yml'),
        path.join(dir, '.github/labels.yml')
      );
      fs.writeFileSync(
        path.join(templatesDir, 'pr_malformed.md'),
        '---\nlabels: [type:bug\n---\n# Malformed\n'
      );
      const result = spawnSync(
        'node',
        [
          path.join(REPO_ROOT, 'scripts/validation/validate-labels-before-creation.cjs'),
          '--scan-templates',
          '--templates-dir',
          templatesDir,
          '--canonical-file',
          path.join(dir, '.github/labels.yml'),
        ],
        { encoding: 'utf8' }
      );
      expect(result.status).not.toBe(0);
      expect(result.stdout).toMatch(/invalid YAML frontmatter|malformed frontmatter/);
    });

    test('non-mapping frontmatter fails the gate', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'template-non-mapping-'));
      const templatesDir = path.join(dir, '.github/PULL_REQUEST_TEMPLATE');
      fs.mkdirSync(templatesDir, { recursive: true });
      fs.copyFileSync(
        path.join(REPO_ROOT, '.github/labels.yml'),
        path.join(dir, '.github/labels.yml')
      );
      fs.writeFileSync(
        path.join(templatesDir, 'pr_sequence.md'),
        '---\n- type:bug\n---\n# Sequence\n'
      );
      const result = spawnSync(
        'node',
        [
          path.join(REPO_ROOT, 'scripts/validation/validate-labels-before-creation.cjs'),
          '--scan-templates',
          '--templates-dir',
          templatesDir,
          '--canonical-file',
          path.join(dir, '.github/labels.yml'),
        ],
        { encoding: 'utf8' }
      );
      expect(result.status).not.toBe(0);
      expect(result.stdout).toMatch(/frontmatter must be a mapping/);
    });

    test('accepts a mapping with null labels', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'template-null-labels-'));
      const templatesDir = path.join(dir, '.github/PULL_REQUEST_TEMPLATE');
      fs.mkdirSync(templatesDir, { recursive: true });
      fs.copyFileSync(
        path.join(REPO_ROOT, '.github/labels.yml'),
        path.join(dir, '.github/labels.yml')
      );
      fs.writeFileSync(
        path.join(templatesDir, 'pr_null_labels.md'),
        '---\nlabels: null\n---\n# No labels\n'
      );
      const result = spawnSync(
        'node',
        [
          path.join(REPO_ROOT, 'scripts/validation/validate-labels-before-creation.cjs'),
          '--scan-templates',
          '--templates-dir',
          templatesDir,
          '--canonical-file',
          path.join(dir, '.github/labels.yml'),
        ],
        { encoding: 'utf8' }
      );
      expect(result.status).toBe(0);
    });

    test('accepts empty frontmatter', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'template-empty-frontmatter-'));
      const templatesDir = path.join(dir, '.github/PULL_REQUEST_TEMPLATE');
      fs.mkdirSync(templatesDir, { recursive: true });
      fs.copyFileSync(
        path.join(REPO_ROOT, '.github/labels.yml'),
        path.join(dir, '.github/labels.yml')
      );
      fs.writeFileSync(path.join(templatesDir, 'pr_empty.md'), '---\n---\n# No metadata\n');
      const result = spawnSync(
        'node',
        [
          path.join(REPO_ROOT, 'scripts/validation/validate-labels-before-creation.cjs'),
          '--scan-templates',
          '--templates-dir',
          templatesDir,
          '--canonical-file',
          path.join(dir, '.github/labels.yml'),
        ],
        { encoding: 'utf8' }
      );
      expect(result.status).toBe(0);
    });

    test('unsupported frontmatter labels values fail the gate', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'template-labels-shape-'));
      const templatesDir = path.join(dir, '.github/PULL_REQUEST_TEMPLATE');
      fs.mkdirSync(templatesDir, { recursive: true });
      fs.copyFileSync(
        path.join(REPO_ROOT, '.github/labels.yml'),
        path.join(dir, '.github/labels.yml')
      );
      fs.writeFileSync(
        path.join(templatesDir, 'pr_shape.md'),
        '---\nlabels:\n  bug: true\n---\n# Shape\n'
      );
      const result = spawnSync(
        'node',
        [
          path.join(REPO_ROOT, 'scripts/validation/validate-labels-before-creation.cjs'),
          '--scan-templates',
          '--templates-dir',
          templatesDir,
          '--canonical-file',
          path.join(dir, '.github/labels.yml'),
        ],
        { encoding: 'utf8' }
      );
      expect(result.status).not.toBe(0);
      expect(result.stdout).toMatch(/labels must be a list|labels must be non-empty/);
    });

    test('a new non-canonical template label fails the gate', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'template-gate-'));
      fs.mkdirSync(path.join(dir, '.github/PULL_REQUEST_TEMPLATE'), {
        recursive: true,
      });
      fs.copyFileSync(
        path.join(REPO_ROOT, '.github/labels.yml'),
        path.join(dir, '.github/labels.yml')
      );
      fs.writeFileSync(
        path.join(dir, '.github/PULL_REQUEST_TEMPLATE/pr_evil.md'),
        '---\nlabels: ["type:bogus"]\n---\n# Evil\n'
      );
      const result = spawnSync(
        'node',
        [
          path.join(REPO_ROOT, 'scripts/validation/validate-labels-before-creation.cjs'),
          '--scan-templates',
          '--templates-dir',
          path.join(dir, '.github/PULL_REQUEST_TEMPLATE'),
          '--canonical-file',
          path.join(dir, '.github/labels.yml'),
        ],
        { encoding: 'utf8' }
      );
      expect(result.status).not.toBe(0);
      expect(result.stdout).toMatch(/type:bogus/);
    });
  });
});
