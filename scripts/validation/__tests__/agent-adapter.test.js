/**
 * Guards the Claude adapter against profile drift. The expected list comes from
 * the canonical root profiles, not a copied fixture, so adding or removing a
 * profile fails until the explicit plugin manifest is updated.
 */

const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

const repositoryRoot = path.resolve(__dirname, '../../..');
const agentsRoot = path.join(repositoryRoot, 'agents');
const adapter = JSON.parse(
  fs.readFileSync(path.join(agentsRoot, '.claude-plugin', 'plugin.json'), 'utf8')
);
const marketplace = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, '.claude-plugin', 'marketplace.json'), 'utf8')
);
const rootProfiles = fs
  .readdirSync(agentsRoot, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.agent.md'))
  .map((entry) => `./${entry.name}`)
  .sort();
const claudeAdapterProfiles = ['./adapters/claude/plan.agent.md'];
const expectedAgentPaths = [
  ...rootProfiles.filter((profile) => profile !== './plan.agent.md'),
  ...claudeAdapterProfiles,
].sort();

describe('Claude agent adapter', () => {
  it('maps every root profile exactly once', () => {
    expect(rootProfiles.length).toBeGreaterThan(0);
    expect(Array.isArray(adapter.agents)).toBe(true);
    expect([...adapter.agents].sort()).toEqual(expectedAgentPaths);
    expect(new Set(adapter.agents).size).toBe(adapter.agents.length);
  });

  it('lists only direct canonical profiles and the approved Claude adapter', () => {
    for (const agentPath of adapter.agents) {
      expect(
        /^\.\/[^/]+\.agent\.md$/.test(agentPath) || claudeAdapterProfiles.includes(agentPath)
      ).toBe(true);
      expect(fs.statSync(path.join(agentsRoot, agentPath)).isFile()).toBe(true);
    }
  });

  it('keeps the planning adapter restricted to Claude tool names', () => {
    const adapterPath = path.join(agentsRoot, 'adapters/claude/plan.agent.md');
    const content = fs.readFileSync(adapterPath, 'utf8');
    const frontmatter = YAML.parse(content.split(/^---$/m)[1]);
    expect(frontmatter.tools).toEqual(['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch']);
  });

  it('resolves the canonical planning profile from the installed plugin root', () => {
    const adapterPath = path.join(agentsRoot, 'adapters/claude/plan.agent.md');
    const content = fs.readFileSync(adapterPath, 'utf8');
    const pluginRoot = path.resolve(
      repositoryRoot,
      marketplace.plugins.find((plugin) => plugin.name === adapter.name).source
    );

    expect(content).toContain('${CLAUDE_PLUGIN_ROOT}/plan.agent.md');
    expect(fs.readFileSync(path.join(pluginRoot, 'plan.agent.md'), 'utf8')).toBe(
      fs.readFileSync(path.join(agentsRoot, 'plan.agent.md'), 'utf8')
    );
  });

  it('excludes legacy AGENT.md files and templates', () => {
    const excludedPaths = adapter.agents.filter(
      (agentPath) =>
        /(^|\/)AGENT\.md$/i.test(agentPath) ||
        /(^|\/)templates?\//i.test(agentPath) ||
        /(^|\/)[^/]*\.template\.md$/i.test(agentPath)
    );

    expect(excludedPaths).toEqual([]);
  });
});

describe('Claude agent marketplace', () => {
  it('identifies the marketplace and its owner', () => {
    expect(marketplace.name).toBe('lightspeed-agent-marketplace');
    expect(marketplace.owner).toEqual({ name: 'LightSpeed Team' });
    expect(Array.isArray(marketplace.plugins)).toBe(true);
  });

  it('resolves the named adapter from ./agents exactly once', () => {
    const adapterEntries = marketplace.plugins.filter((plugin) => plugin.name === adapter.name);

    expect(adapter.name).toBe('lightspeed-agents');
    expect(adapterEntries).toHaveLength(1);
    expect(adapterEntries[0].source).toBe('./agents');
    expect(path.resolve(repositoryRoot, adapterEntries[0].source)).toBe(agentsRoot);
  });
});

describe('Claude adapter documentation workflow', () => {
  const workflow = YAML.parse(
    fs.readFileSync(path.join(repositoryRoot, '.github/workflows/documentation.yml'), 'utf8')
  );
  const job = workflow.jobs['claude-agent-adapter'];

  it('pins Claude Code 2.1.332 and validates only the adapter and root marketplace', () => {
    expect(job).toBeDefined();
    const installStep = job.steps.find((step) => step.name === 'Install Claude Code 2.1.332');
    const validationCommands = job.steps
      .filter((step) => typeof step.run === 'string' && step.run.includes('claude plugin validate'))
      .map((step) => step.run.trim());

    expect(installStep.run).toContain('@anthropic-ai/claude-code@2.1.332');
    expect(installStep.run).toContain('--include=optional');
    expect(installStep.run).toContain('--foreground-scripts');
    expect(installStep.run).not.toContain('@latest');
    expect(validationCommands).toEqual([
      'claude plugin validate agents --strict --json',
      'claude plugin validate .claude-plugin/marketplace.json --strict --json',
    ]);
  });

  it('triggers for root marketplace changes', () => {
    expect(workflow.on.pull_request.paths).toContain('.claude-plugin/**');
    expect(workflow.on.push.paths).toContain('.claude-plugin/**');
  });
});
