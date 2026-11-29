/**
 * Unit Tests: Structure Validation (T044)
 * Phase 4: Canonical Agent Profile Inventory
 * Jest test suite for StructureChecker and PackageJsonValidator
 */

import StructureChecker from '../lib/structure-checker.js';
import PackageJsonValidator from '../lib/package-json-validator.js';
import { listAgentNames } from '../lib/package-conventions.js';
import fs from 'fs';
import path from 'path';

const __dirname = path.join(process.cwd(), 'scripts', 'validation', '__tests__');
const testFixturesDir = path.join(__dirname, '../__fixtures__');

// Self-contained organisation root: package naming scope, licence and the agent
// list come from here, so the tests do not depend on the live repository.
const ORG_ROOT = path.join(testFixturesDir, 'org-root');
const ORG_LICENSE = 'GPL-3.0-or-later';
const VALID_AGENT_PROFILE = `---
name: other-agent
description: Fixture profile.
file_type: agent
title: Other Agent
last_updated: "2026-11-27"
---

# Other Agent
`;

beforeAll(() => {
  fs.mkdirSync(path.join(ORG_ROOT, 'agents', 'other-agent'), { recursive: true });
  fs.writeFileSync(path.join(ORG_ROOT, 'agents', 'other-agent.agent.md'), VALID_AGENT_PROFILE);
  fs.writeFileSync(
    path.join(ORG_ROOT, 'package.json'),
    JSON.stringify({ name: '@lightspeedwp/fixture-root', license: ORG_LICENSE })
  );
});

afterAll(() => {
  fs.rmSync(ORG_ROOT, { recursive: true, force: true });
});

describe('StructureChecker', () => {
  describe('checkAgent', () => {
    it('should identify conformant agent with all 7 components', () => {
      const checker = new StructureChecker({ rootDir: ORG_ROOT });
      const testAgentPath = path.join(testFixturesDir, 'conformant-agent');

      // Create test agent structure
      fs.mkdirSync(testAgentPath, { recursive: true });
      fs.mkdirSync(path.join(testAgentPath, 'skills'), { recursive: true });
      fs.mkdirSync(path.join(testAgentPath, 'tests'), { recursive: true });
      fs.mkdirSync(path.join(testAgentPath, 'config'), { recursive: true });
      fs.writeFileSync(
        path.join(testAgentPath, 'AGENTS.md'),
        '# Conformant Agent\n\n' +
          'Description: a fixture agent used to verify StructureChecker reports zero issues for a fully complete agent folder.\n\n' +
          'Capabilities: exercises every required file and directory.\n\n' +
          'Skills: none, this is a structure-only fixture.'
      );
      fs.writeFileSync(
        path.join(testAgentPath, 'CHANGELOG.md'),
        '# Changelog\n\n## [1.0.0]\n\n### Added\n\n- Initial release of the conformant-agent test fixture used by structure-validation.test.js'
      );
      fs.writeFileSync(
        path.join(testAgentPath, 'package.json'),
        JSON.stringify({
          name: '@lightspeedwp/conformant-agent',
          version: '1.0.0',
          description: 'Conformant agent fixture',
          type: 'module',
          main: 'index.js',
          license: ORG_LICENSE,
          scripts: { test: 'jest', lint: 'eslint', format: 'prettier', build: 'node index.js' },
          devDependencies: { jest: '^30.0.0', eslint: '^10.0.0', prettier: '^3.0.0' },
          engines: { node: '>=18.0.0' },
        })
      );
      fs.writeFileSync(path.join(testAgentPath, 'index.js'), 'export default {};');
      fs.writeFileSync(path.join(testAgentPath, 'README.md'), '# README');
      fs.writeFileSync(path.join(testAgentPath, 'config', 'default.json'), '{}');
      fs.writeFileSync(path.join(testAgentPath, 'config', '.env.example'), '# env');

      const result = checker.checkAgent(testAgentPath);

      expect(result.conformant).toBe(true);
      expect(result.present.length).toBe(7);
      expect(result.missing.length).toBe(0);
      expect(result.issues.length).toBe(0);

      // Cleanup
      fs.rmSync(testAgentPath, { recursive: true });
    });

    it('accepts __tests__/ in place of tests/ without a warning (GIT-2307)', () => {
      const checker = new StructureChecker({ rootDir: ORG_ROOT });
      const altAgentPath = path.join(testFixturesDir, 'alt-tests-agent');

      try {
        fs.mkdirSync(path.join(altAgentPath, '__tests__'), { recursive: true });
        const result = checker.checkAgent(altAgentPath);

        expect(result.present).toContain('tests');
        expect(result.missing.map((item) => item.component)).not.toContain('tests');
        expect(result.issues.filter((issue) => issue.component === 'tests')).toEqual([]);
      } finally {
        fs.rmSync(altAgentPath, { recursive: true, force: true });
      }
    });

    it('uses __tests__/ when a file named tests shadows the directory name (GIT-2307)', () => {
      const checker = new StructureChecker({ rootDir: ORG_ROOT });
      const shadowPath = path.join(testFixturesDir, 'shadow-tests-agent');

      try {
        fs.mkdirSync(path.join(shadowPath, '__tests__'), { recursive: true });
        fs.writeFileSync(path.join(shadowPath, 'tests'), 'not a directory');
        const result = checker.checkAgent(shadowPath);

        expect(result.present).toContain('tests');
        expect(result.missing.map((item) => item.component)).not.toContain('tests');
      } finally {
        fs.rmSync(shadowPath, { recursive: true, force: true });
      }
    });

    it('reports tests as missing when only a file named tests exists (GIT-2307)', () => {
      const checker = new StructureChecker({ rootDir: ORG_ROOT });
      const fileOnlyPath = path.join(testFixturesDir, 'file-tests-agent');

      try {
        fs.mkdirSync(fileOnlyPath, { recursive: true });
        fs.writeFileSync(path.join(fileOnlyPath, 'tests'), 'not a directory');
        const result = checker.checkAgent(fileOnlyPath);

        expect(result.present).not.toContain('tests');
        expect(result.missing.map((item) => item.component)).toContain('tests');
      } finally {
        fs.rmSync(fileOnlyPath, { recursive: true, force: true });
      }
    });

    it('falls back to the legacy AGENT.md when a directory named AGENTS.md exists', () => {
      const checker = new StructureChecker({ rootDir: ORG_ROOT });
      const legacyPath = path.join(testFixturesDir, 'dir-agents-md-agent');

      try {
        fs.mkdirSync(path.join(legacyPath, 'AGENTS.md'), { recursive: true });
        fs.writeFileSync(path.join(legacyPath, 'AGENT.md'), '# Legacy\n');
        const result = checker.checkAgent(legacyPath);

        expect(result.present).toContain('AGENTS.md');
        expect(result.issues.some((issue) => issue.component === 'AGENT.md')).toBe(true);
      } finally {
        fs.rmSync(legacyPath, { recursive: true, force: true });
      }
    });

    describe('agent instructions file (#3464)', () => {
      const agentPath = path.join(testFixturesDir, 'instructions-agent');

      /**
       * Builds a complete agent folder whose instructions file is `instructionsFile`, or
       * has none when it is null.
       * @param {string | null} instructionsFile - AGENTS.md, AGENT.md or null
       * @returns {object} The checker result
       */
      function check(instructionsFile) {
        fs.mkdirSync(path.join(agentPath, 'skills'), { recursive: true });
        fs.mkdirSync(path.join(agentPath, 'tests'), { recursive: true });
        fs.mkdirSync(path.join(agentPath, 'config'), { recursive: true });
        if (instructionsFile) {
          fs.writeFileSync(path.join(agentPath, instructionsFile), '# Agent\n');
        }
        fs.writeFileSync(
          path.join(agentPath, 'CHANGELOG.md'),
          '# Changelog\n\n## [1.0.0]\n\n### Added\n\n- Initial release of the instructions-agent test fixture used by structure-validation.test.js'
        );
        fs.writeFileSync(
          path.join(agentPath, 'package.json'),
          JSON.stringify({
            name: '@lightspeedwp/instructions-agent',
            version: '1.0.0',
            description: 'Fixture',
            type: 'module',
            main: 'index.js',
            license: ORG_LICENSE,
            scripts: { test: 'jest', lint: 'eslint' },
            engines: { node: '>=18.0.0' },
          })
        );
        fs.writeFileSync(path.join(agentPath, 'index.js'), 'export default {};');
        fs.writeFileSync(path.join(agentPath, 'README.md'), '# README');
        fs.writeFileSync(path.join(agentPath, 'config', 'default.json'), '{}');
        fs.writeFileSync(path.join(agentPath, 'config', '.env.example'), '# env');
        return new StructureChecker({ rootDir: ORG_ROOT }).checkAgent(agentPath);
      }

      afterEach(() => {
        fs.rmSync(agentPath, { recursive: true, force: true });
      });

      it('accepts AGENTS.md without a warning, whatever it contains', () => {
        const result = check('AGENTS.md');

        expect(result.conformant).toBe(true);
        expect(result.present).toContain('AGENTS.md');
        expect(result.issues.filter((issue) => /^AGENTS?\.md$/.test(issue.component))).toEqual([]);
      });

      it('accepts the legacy AGENT.md but warns that it is retired', () => {
        const result = check('AGENT.md');

        expect(result.conformant).toBe(true);
        expect(result.missing).toEqual([]);
        expect(result.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              component: 'AGENT.md',
              severity: 'warning',
              message: expect.stringContaining('AGENTS.md'),
            }),
          ])
        );
      });

      it('reports AGENTS.md as the missing component when neither file exists', () => {
        const result = check(null);

        expect(result.conformant).toBe(false);
        expect(result.missing.map((m) => m.component)).toEqual(['AGENTS.md']);
      });
    });

    it('should identify non-conformant agent with missing components', () => {
      const checker = new StructureChecker({ rootDir: __dirname });
      const testAgentPath = path.join(testFixturesDir, 'non-conformant-agent');

      // Create incomplete agent structure
      fs.mkdirSync(testAgentPath, { recursive: true });
      fs.mkdirSync(path.join(testAgentPath, 'tests'), { recursive: true });
      fs.writeFileSync(path.join(testAgentPath, 'AGENT.md'), '# Agent');
      fs.writeFileSync(path.join(testAgentPath, 'README.md'), '# README');

      const result = checker.checkAgent(testAgentPath);

      expect(result.conformant).toBe(false);
      expect(result.missing.length).toBeGreaterThan(0);
      expect(result.missing.map((m) => m.component)).toContain('CHANGELOG.md');
      expect(result.missing.map((m) => m.component)).toContain('package.json');
      expect(result.missing.map((m) => m.component)).toContain('skills');

      // Cleanup
      fs.rmSync(testAgentPath, { recursive: true });
    });

    it('should validate package.json name matches agent name', () => {
      const checker = new StructureChecker({ rootDir: ORG_ROOT });
      const testAgentPath = path.join(testFixturesDir, 'name-mismatch-agent');

      // Create agent with mismatched package name
      fs.mkdirSync(testAgentPath, { recursive: true });
      fs.mkdirSync(path.join(testAgentPath, 'skills'), { recursive: true });
      fs.mkdirSync(path.join(testAgentPath, 'tests'), { recursive: true });
      fs.mkdirSync(path.join(testAgentPath, 'config'), { recursive: true });
      fs.writeFileSync(path.join(testAgentPath, 'AGENT.md'), '# Agent');
      fs.writeFileSync(
        path.join(testAgentPath, 'CHANGELOG.md'),
        '# Changelog\n## [1.0.0]\n### Added\n- Initial'
      );
      fs.writeFileSync(
        path.join(testAgentPath, 'package.json'),
        JSON.stringify({
          name: 'wrong-name',
          version: '1.0.0',
          type: 'module',
          main: 'index.js',
          scripts: { test: 'jest' },
        })
      );
      fs.writeFileSync(path.join(testAgentPath, 'README.md'), '# README');
      fs.writeFileSync(path.join(testAgentPath, 'config', 'default.json'), '{}');
      fs.writeFileSync(path.join(testAgentPath, 'config', '.env.example'), '# env');

      const result = checker.checkAgent(testAgentPath);

      expect(result.conformant).toBe(false);
      expect(result.issues.some((i) => i.message.includes('should be'))).toBe(true);

      // Cleanup
      fs.rmSync(testAgentPath, { recursive: true });
    });
  });

  describe('validatePackageJson', () => {
    it('should identify missing required fields', () => {
      const checker = new StructureChecker();
      const tempPath = path.join(testFixturesDir, 'package.json');
      fs.writeFileSync(tempPath, JSON.stringify({}));

      const result = checker.validatePackageJson(tempPath, 'test-agent');

      expect(result.valid).toBe(false);
      expect(result.issues.length).toBeGreaterThan(0);

      fs.unlinkSync(tempPath);
    });

    it('should validate type field is module', () => {
      const checker = new StructureChecker({ rootDir: ORG_ROOT });
      const tempPath = path.join(testFixturesDir, 'package.json');
      fs.writeFileSync(
        tempPath,
        JSON.stringify({
          name: '@lightspeedwp/test-agent',
          version: '1.0.0',
          type: 'commonjs',
        })
      );

      const result = checker.validatePackageJson(tempPath, 'test-agent');

      expect(result.valid).toBe(false);
      expect(result.issues.some((i) => i.message.includes('module'))).toBe(true);

      fs.unlinkSync(tempPath);
    });
  });

  describe('generateSummary', () => {
    it('should calculate conformance percentage', () => {
      const checker = new StructureChecker();

      // Simulate results
      checker.results = {
        total: 10,
        conformant: 7,
        nonConformant: 3,
        byAgent: [],
      };

      const summary = checker.generateSummary();

      expect(summary.summary.total).toBe(10);
      expect(summary.summary.conformant).toBe(7);
      expect(summary.summary.nonConformant).toBe(3);
      expect(summary.summary.conformancePercentage).toBe(70);
    });
  });

  // The Phase 4 audit creates agents/reports before it scans, so the scan used
  // to count its own output as a non-conformant agent and inflate the
  // denominator. Reproduce that ordering here.
  describe('checkAllAgents', () => {
    const agentsDir = path.join(ORG_ROOT, 'agents');
    const reportsDir = path.join(agentsDir, 'reports');

    afterEach(() => {
      fs.rmSync(reportsDir, { recursive: true, force: true });
    });

    it('keeps the canonical profile inventory separate from optional implementation folders', () => {
      const checker = new StructureChecker({ rootDir: ORG_ROOT });
      const results = checker.checkAllAgents();

      expect(results.total).toBe(1);
      expect(results.conformant).toBe(1);
      expect(results.byAgent[0]).toMatchObject({
        agent: 'other-agent',
        conformant: true,
        componentCount: 1,
        maxComponents: 1,
      });
    });

    it('marks every root profile with a duplicate YAML name non-conformant', () => {
      const rootDir = fs.mkdtempSync(path.join(testFixturesDir, 'duplicate-profile-names-'));
      const profilesDir = path.join(rootDir, 'agents');

      try {
        fs.mkdirSync(profilesDir, { recursive: true });
        const duplicateProfile = VALID_AGENT_PROFILE.replace(
          'name: other-agent',
          'name: Shared Reviewer'
        );
        fs.writeFileSync(path.join(profilesDir, 'alpha.agent.md'), `\uFEFF${duplicateProfile}`);
        fs.writeFileSync(path.join(profilesDir, 'beta.agent.md'), duplicateProfile);

        const results = new StructureChecker({ rootDir }).checkAllAgents();

        expect(results).toMatchObject({ total: 2, conformant: 0, nonConformant: 2 });
        expect(results.byAgent.map((entry) => entry.agent)).toEqual(['alpha', 'beta']);
        for (const [agentName, otherId] of [
          ['alpha', 'beta'],
          ['beta', 'alpha'],
        ]) {
          const result = results.byAgent.find((entry) => entry.agent === agentName);
          expect(result).toMatchObject({
            agent: agentName,
            conformant: false,
            present: ['canonical profile'],
            missing: [],
            componentCount: 1,
            maxComponents: 1,
          });
          expect(result.issues).toEqual([
            {
              component: `${agentName}.agent.md`,
              severity: 'error',
              message:
                `Duplicate canonical YAML name "Shared Reviewer" is also used by ${otherId}. ` +
                'Fix: give every root agents/*.agent.md profile a unique YAML name.',
            },
          ]);
        }
      } finally {
        fs.rmSync(rootDir, { recursive: true, force: true });
      }
    });

    it('rejects a broken-only profile whilst accepting a valid profile without an implementation folder', () => {
      const rootDir = fs.mkdtempSync(path.join(testFixturesDir, 'profile-validation-'));
      const profilesDir = path.join(rootDir, 'agents');

      try {
        fs.mkdirSync(profilesDir, { recursive: true });
        fs.writeFileSync(path.join(profilesDir, 'broken.agent.md'), '# Broken-only profile\n');
        fs.writeFileSync(path.join(profilesDir, 'other-agent.agent.md'), VALID_AGENT_PROFILE);

        const results = new StructureChecker({ rootDir }).checkAllAgents();
        const broken = results.byAgent.find((entry) => entry.agent === 'broken');
        const valid = results.byAgent.find((entry) => entry.agent === 'other-agent');

        expect(results).toMatchObject({ total: 2, conformant: 1, nonConformant: 1 });
        expect(valid).toMatchObject({
          conformant: true,
          present: ['canonical profile'],
          missing: [],
          issues: [],
          componentCount: 1,
          maxComponents: 1,
        });
        expect(broken).toMatchObject({
          conformant: false,
          present: ['canonical profile'],
          missing: [],
          componentCount: 1,
          maxComponents: 1,
        });
        expect(broken.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              component: 'broken.agent.md',
              severity: 'error',
              message: 'No YAML frontmatter found',
            }),
          ])
        );
      } finally {
        fs.rmSync(rootDir, { recursive: true, force: true });
      }
    });

    it('should not count the audit output directory as an agent', () => {
      fs.mkdirSync(reportsDir, { recursive: true });

      const checker = new StructureChecker({ rootDir: ORG_ROOT });
      const results = checker.checkAllAgents();

      expect(results.byAgent.map((entry) => entry.agent)).not.toContain('reports');
      expect(results.total).toBe(1);
    });

    it('should report the same agent count whether or not the output directory exists', () => {
      const checker = new StructureChecker({ rootDir: ORG_ROOT });
      const before = checker.checkAllAgents().total;

      fs.mkdirSync(reportsDir, { recursive: true });

      const after = new StructureChecker({ rootDir: ORG_ROOT }).checkAllAgents().total;

      expect(after).toBe(before);
    });
  });
});

describe('PackageJsonValidator', () => {
  describe('validate', () => {
    it('should validate conformant package.json', () => {
      const validator = new PackageJsonValidator({ rootDir: ORG_ROOT });
      const tempDir = path.join(testFixturesDir, 'valid-agent');
      fs.mkdirSync(tempDir, { recursive: true });
      const packageJsonPath = path.join(tempDir, 'package.json');

      fs.writeFileSync(
        packageJsonPath,
        JSON.stringify({
          name: '@lightspeedwp/valid-agent',
          version: '1.0.0',
          description: 'Test agent',
          main: 'index.js',
          type: 'module',
          license: ORG_LICENSE,
          engines: { node: '>=18.0.0' },
          scripts: { test: 'jest', lint: 'eslint' },
          devDependencies: { jest: '^29.0.0', eslint: '^8.0.0' },
        })
      );
      fs.writeFileSync(path.join(tempDir, 'index.js'), 'export default {};');

      const result = validator.validate(packageJsonPath);

      expect(result.valid).toBe(true);
      expect(result.errors.length).toBe(0);

      fs.rmSync(tempDir, { recursive: true });
    });

    it('should reject agent-to-agent dependencies', () => {
      const validator = new PackageJsonValidator({ rootDir: ORG_ROOT });
      const tempDir = path.join(testFixturesDir, 'invalid-agent');
      fs.mkdirSync(tempDir, { recursive: true });
      const packageJsonPath = path.join(tempDir, 'package.json');

      fs.writeFileSync(
        packageJsonPath,
        JSON.stringify({
          name: '@lightspeedwp/invalid-agent',
          version: '1.0.0',
          description: 'Test agent',
          main: 'index.js',
          type: 'module',
          scripts: { test: 'jest' },
          dependencies: { '@lightspeedwp/other-agent': '^1.0.0' },
        })
      );

      const result = validator.validate(packageJsonPath);

      expect(result.valid).toBe(false);
      expect(
        result.errors.some((e) => e.message.includes('Should not depend on other agents'))
      ).toBe(true);

      fs.rmSync(tempDir, { recursive: true });
    });

    it('should validate semver version format', () => {
      const validator = new PackageJsonValidator();

      expect(validator.isSemver('1.0.0')).toBe(true);
      expect(validator.isSemver('2.1.3')).toBe(true);
      expect(validator.isSemver('0.0.1')).toBe(true);
      expect(validator.isSemver('1.0')).toBe(false);
      expect(validator.isSemver('latest')).toBe(false);
    });

    it('should reject missing mandatory licence and unresolved main files', () => {
      const validator = new PackageJsonValidator({ rootDir: ORG_ROOT });
      const tempDir = path.join(testFixturesDir, 'missing-package-fields-agent');
      fs.mkdirSync(tempDir, { recursive: true });
      const packageJsonPath = path.join(tempDir, 'package.json');

      fs.writeFileSync(
        packageJsonPath,
        JSON.stringify({
          name: '@lightspeedwp/missing-package-fields-agent',
          version: '1.0.0',
          description: 'Test agent',
          main: 'missing.js',
          type: 'module',
          engines: { node: '>=18.0.0' },
          scripts: { test: 'jest', lint: 'eslint' },
        })
      );

      const result = validator.validate(packageJsonPath);

      expect(result.valid).toBe(false);
      expect(result.errors.map((error) => error.field)).toEqual(
        expect.arrayContaining(['license', 'main'])
      );

      fs.rmSync(tempDir, { recursive: true });
    });

    it.each([undefined, 'not-a-range'])(
      'should reject a missing or invalid Node.js engine range (%s)',
      (nodeRange) => {
        const validator = new PackageJsonValidator({ rootDir: ORG_ROOT });
        const tempDir = path.join(testFixturesDir, 'invalid-engine-agent');
        fs.mkdirSync(tempDir, { recursive: true });
        fs.writeFileSync(path.join(tempDir, 'index.js'), 'export default {};');
        const packageJsonPath = path.join(tempDir, 'package.json');
        const packageJson = {
          name: '@lightspeedwp/invalid-engine-agent',
          version: '1.0.0',
          description: 'Test agent',
          main: 'index.js',
          type: 'module',
          license: ORG_LICENSE,
          scripts: { test: 'jest', lint: 'eslint' },
          engines: nodeRange === undefined ? {} : { node: nodeRange },
        };
        fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson));

        const result = validator.validate(packageJsonPath);

        expect(result.valid).toBe(false);
        expect(result.errors.some((error) => error.field === 'engines.node')).toBe(true);

        fs.rmSync(tempDir, { recursive: true });
      }
    );
  });
});

// listAgentNames feeds the package validator, so the audit output directory
// has to be excluded there too or every agent package is validated against a
// phantom agent named "reports".
describe('listAgentNames', () => {
  const reportsDir = path.join(ORG_ROOT, 'agents', 'reports');

  afterEach(() => {
    fs.rmSync(reportsDir, { recursive: true, force: true });
  });

  it('should list real agents', () => {
    expect(listAgentNames(ORG_ROOT).has('other-agent')).toBe(true);
  });

  it('should exclude the audit output directory', () => {
    fs.mkdirSync(reportsDir, { recursive: true });

    const before = listAgentNames(ORG_ROOT).size;
    fs.rmSync(reportsDir, { recursive: true, force: true });

    expect(before).toBe(listAgentNames(ORG_ROOT).size);
    expect(listAgentNames(ORG_ROOT).has('reports')).toBe(false);
  });
});

// Ensure fixtures directory exists
if (!fs.existsSync(testFixturesDir)) {
  fs.mkdirSync(testFixturesDir, { recursive: true });
}
