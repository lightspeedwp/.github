const {
  isAllowedBranch,
  normaliseBranchName,
} = require('../branch-policy/validate-main-branch-pr.cjs');

describe('validate-main-branch-pr', () => {
  const repo = 'lightspeedwp/.github';

  it('allows release and hotfix branches', () => {
    expect(isAllowedBranch('release/v1.2.3', 'main', repo, repo)).toBe(true);
    expect(isAllowedBranch('hotfix/security-fix', 'main', repo, repo)).toBe(true);
  });

  it('rejects non-release branches', () => {
    expect(isAllowedBranch('fix/main-protection', 'main', repo, repo)).toBe(false);
    expect(isAllowedBranch('develop', 'release/x', repo, repo)).toBe(false);
  });

  it('normalises refs/heads prefixes', () => {
    expect(normaliseBranchName('refs/heads/release/v1.2.3')).toBe('release/v1.2.3');
  });
});
