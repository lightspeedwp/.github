/**
 * Task Planner Agent — Metadata Validation Tests
 * Validates the canonical root profile and retained implementation assets.
 */

const fs = require('fs');
const yaml = require('js-yaml');
const path = require('path');

const agentRoot = path.join(__dirname, '..');
const repositoryRoot = path.join(agentRoot, '..', '..');
const profilePath = path.join(agentRoot, '..', 'task-planner-agent.agent.md');

function readProfileFrontmatter() {
  const content = fs.readFileSync(profilePath, 'utf8');
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);

  expect(match).toBeDefined();
  return yaml.load(match[1]);
}

describe('Task Planner Agent — Metadata Validation', () => {
  it('should use the canonical root profile instead of the legacy AGENT.md', () => {
    expect(fs.existsSync(profilePath)).toBe(true);
    expect(fs.existsSync(path.join(agentRoot, 'AGENT.md'))).toBe(false);
  });

  it('should have valid canonical frontmatter', () => {
    const frontmatter = readProfileFrontmatter();

    expect(frontmatter).toEqual(
      expect.objectContaining({
        file_type: 'agent',
        name: 'task-planner',
        title: 'Task Planner Agent',
        status: 'draft',
        category: 'planning',
        maintainer: 'Ash Shaw',
        owners: ['lightspeedwp/maintainers'],
        visibility: 'public',
        domain: 'generic',
      })
    );
    expect(frontmatter.description).toEqual(expect.any(String));
    expect(frontmatter.description.trim()).not.toBe('');
    expect(frontmatter.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(frontmatter.last_updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(frontmatter.tags).toEqual(
      expect.arrayContaining(['task-planning', 'dependency-mapping'])
    );
  });

  it('should expose tools as a normalised list without legacy metadata fields', () => {
    const frontmatter = readProfileFrontmatter();

    expect(frontmatter.tools).toEqual(
      expect.arrayContaining([
        'requirement_validator',
        'approach_synthesizer',
        'task_generator',
        'dependency_analyzer',
        'milestone_estimator',
        'plan_generator',
      ])
    );
    expect(
      frontmatter.tools.every(
        (tool) =>
          typeof tool === 'string' && tool.trim() === tool && tool.length > 0 && !tool.includes(',')
      )
    ).toBe(true);
    expect(frontmatter).not.toHaveProperty('providers');
    expect(frontmatter).not.toHaveProperty('capabilities');
  });

  it('should declare the migrated permissions contract', () => {
    const frontmatter = readProfileFrontmatter();

    expect(frontmatter.permissions).toEqual(['read', 'write']);
  });

  it('should retain the implementation path and migration provenance', () => {
    const frontmatter = readProfileFrontmatter();
    const implementationPath = path.join(repositoryRoot, frontmatter.implementation);

    expect(frontmatter.implementation).toBe('agents/task-planner-agent/');
    expect(fs.statSync(implementationPath).isDirectory()).toBe(true);
    expect(frontmatter.metadata).toEqual({
      original_domain: 'planning',
      original_status: 'in-development',
    });
  });

  it('should have shared core-prompt.md', () => {
    const corePath = path.join(agentRoot, 'shared/core-prompt.md');
    expect(fs.existsSync(corePath)).toBe(true);

    const content = fs.readFileSync(corePath, 'utf8');
    expect(content).toContain('Task Planner Agent');
    expect(content).toContain('Core Responsibilities');
  });
});

describe('Task Planner Agent — Provider Implementations', () => {
  const providers = ['claude', 'copilot', 'openai'];

  providers.forEach((provider) => {
    describe(`${provider} provider`, () => {
      const agentPath = path.join(agentRoot, provider, 'agent.md');

      it(`should have valid ${provider}/agent.md`, () => {
        const content = fs.readFileSync(agentPath, 'utf8');

        expect(content).toContain('Provider Configuration');
        expect(content).toContain('Model:');
      });

      it(`should document ${provider}-specific optimisations`, () => {
        const content = fs.readFileSync(agentPath, 'utf8');

        expect(content).toContain('Optimizations');
        expect(content).toContain('Implementation Notes');
      });

      it(`should include testing guidance for ${provider}`, () => {
        const content = fs.readFileSync(agentPath, 'utf8');

        expect(content).toContain('Testing');
      });
    });
  });
});
