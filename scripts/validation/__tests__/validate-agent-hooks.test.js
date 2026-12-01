const fs = require('fs');
const os = require('os');
const path = require('path');
const repoRootForTests = path.resolve(__dirname, '../../..');
const {
  findAgentDirs,
  findSecurityTargets,
  normaliseSecurityTargets,
  readAgentContract,
} = require('../validate-agent-hooks.cjs');

function write(root, relativePath, content) {
  const target = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

function agent(frontmatter) {
  return `---\n${frontmatter}\n---\n\n# Agent\n`;
}

describe('validate-agent-hooks contract selection', () => {
  let root;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-hooks-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('keeps an ordinary single-provider AGENT.md out of multi-provider validation', () => {
    write(root, 'agents/meta-agent/AGENT.md', agent('target: github-copilot\nversion: v1.1'));
    expect(readAgentContract(path.join(root, 'agents/meta-agent'))).toEqual({
      frontmatter: { target: 'github-copilot', version: 'v1.1' },
      multiProvider: false,
      errors: [],
    });
  });

  it('selects multi-provider validation when providers or capabilities are present', () => {
    write(
      root,
      'agents/testing-agent/AGENT.md',
      agent('providers:\n  - claude\n  - openai\ncapabilities:\n  - testing')
    );
    expect(readAgentContract(path.join(root, 'agents/testing-agent')).multiProvider).toBe(true);
  });

  it('keeps incomplete or wrongly typed provider declarations in multi-provider validation', () => {
    write(root, 'agents/incomplete/AGENT.md', agent('providers:\n  - claude'));
    write(root, 'agents/wrong-type/AGENT.md', agent('providers: claude'));
    expect(readAgentContract(path.join(root, 'agents/incomplete')).multiProvider).toBe(true);
    expect(readAgentContract(path.join(root, 'agents/wrong-type')).multiProvider).toBe(true);
  });

  it('fails closed for missing, malformed and non-mapping frontmatter', () => {
    write(root, 'agents/malformed/AGENT.md', '# No frontmatter\n');
    write(root, 'agents/non-mapping/AGENT.md', agent('42'));
    expect(readAgentContract(path.join(root, 'agents/malformed')).errors).toHaveLength(1);
    expect(readAgentContract(path.join(root, 'agents/non-mapping')).errors).toHaveLength(1);
    expect(readAgentContract(path.join(root, 'agents/missing')).errors).toHaveLength(1);
  });
});

describe('validate-agent-hooks security discovery', () => {
  let root;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-security-targets-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('scans a standalone profile and its generated implementation directory once', () => {
    write(root, 'agents/example.agent.md', '# Profile\n');
    write(root, 'agents/example/SKILL.md', '# Skill\n');
    write(root, 'agents/example/README.md', '# Implementation\n');
    const agentsDir = path.join(root, 'agents');
    expect(findSecurityTargets(agentsDir)).toEqual([
      path.join(agentsDir, 'example'),
      path.join(agentsDir, 'example.agent.md'),
    ]);
  });

  it('deduplicates an implementation directory that also contains AGENT.md', () => {
    write(root, 'agents/example.agent.md', '# Profile\n');
    write(root, 'agents/example/AGENT.md', agent('target: github-copilot'));
    const agentsDir = path.join(root, 'agents');
    const dirs = findAgentDirs(agentsDir);
    expect(dirs).toEqual([path.join(agentsDir, 'example')]);
    expect(findSecurityTargets(agentsDir, dirs)).toEqual([
      path.join(agentsDir, 'example'),
      path.join(agentsDir, 'example.agent.md'),
    ]);
  });

  it('removes nested targets already covered by an ancestor directory scan', () => {
    write(root, 'agents/example/AGENT.md', agent('target: github-copilot'));
    write(root, 'agents/example/nested/AGENT.md', agent('target: github-copilot'));
    const agentsDir = path.join(root, 'agents');
    const dirs = findAgentDirs(agentsDir);
    expect(findSecurityTargets(agentsDir, dirs)).toEqual([path.join(agentsDir, 'example')]);
  });

  it('keeps an explicitly selected symlinked implementation directory', () => {
    const agentsDir = path.join(root, 'agents');
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-hooks-linked-'));
    try {
      write(root, 'agents/AGENT.md', agent('target: github-copilot'));
      write(root, 'agents/linked.agent.md', '# Profile\n');
      fs.symlinkSync(outside, path.join(agentsDir, 'linked'), 'dir');
      const targets = findSecurityTargets(agentsDir, []);
      expect(targets).toContain(path.join(agentsDir, 'linked'));
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('keeps a nested target reached through an intermediate symlink', () => {
    const agentsDir = path.join(root, 'agents');
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-hooks-nested-'));
    try {
      write(root, 'agents/AGENT.md', agent('target: github-copilot'));
      fs.symlinkSync(outside, path.join(agentsDir, 'linked'), 'dir');
      const nested = path.join(agentsDir, 'linked', 'implementation');
      fs.mkdirSync(path.join(outside, 'implementation'), { recursive: true });
      expect(normaliseSecurityTargets([agentsDir, nested])).toContain(nested);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('the security auditor traverses an explicitly retained symlink root', () => {
    const security = require(path.join(repoRootForTests, 'hooks/agent-security-auditor'));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-hooks-audit-'));
    try {
      write(root, 'agents/AGENT.md', agent('target: github-copilot'));
      write(root, 'agents/linked.agent.md', '# Profile\n');
      fs.symlinkSync(outside, path.join(root, 'agents', 'linked'), 'dir');
      fs.writeFileSync(
        path.join(outside, 'impl.js'),
        'const token = "sk_live_a1b2c3d4e5f6g7h8";\n'
      );
      const targets = findSecurityTargets(path.join(root, 'agents'), []);
      const linked = path.join(root, 'agents', 'linked');
      expect(targets).toContain(linked);
      const result = security.validate(linked);
      expect(result.valid).toBe(false);
      expect(result.errors.join(' ')).toContain('Hardcoded credential');
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('still deduplicates nested targets when the checkout root is symlinked', () => {
    const realRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-hooks-real-'));
    const alias = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-hooks-alias-'));
    const linkedRoot = path.join(alias, 'checkout');
    try {
      fs.symlinkSync(realRoot, linkedRoot, 'dir');
      write(linkedRoot, 'agents/example/AGENT.md', agent('target: github-copilot'));
      write(linkedRoot, 'agents/example/nested/AGENT.md', agent('target: github-copilot'));
      const agentsDir = path.join(linkedRoot, 'agents');
      const dirs = findAgentDirs(agentsDir);
      expect(findSecurityTargets(agentsDir, dirs)).toEqual([path.join(agentsDir, 'example')]);
    } finally {
      fs.rmSync(realRoot, { recursive: true, force: true });
      fs.rmSync(alias, { recursive: true, force: true });
    }
  });

  it('deduplicates repeated file and plugin targets', () => {
    const profile = path.join(root, 'agents/example.agent.md');
    write(root, 'agents/example.agent.md', '# Profile\n');
    expect(normaliseSecurityTargets([profile, profile])).toEqual([profile]);
  });
});
