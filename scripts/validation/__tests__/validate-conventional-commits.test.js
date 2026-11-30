jest.mock('child_process', () => ({ execFileSync: jest.fn() }));

const { execFileSync } = require('child_process');
const { validateCommit, getGitLog, validateGitLog } = require('../validate-conventional-commits');

describe('validate-conventional-commits', () => {
  describe('git reference validation', () => {
    it('rejects option-like references before invoking git', () => {
      expect(() => getGitLog('--help')).toThrow('Invalid git reference format');
      expect(() => validateGitLog('-C')).toThrow('Invalid git reference format');
    });
  });

  describe('commit limit validation', () => {
    it.each([0, -1, 1.5, '1; exit 0'])('rejects invalid limit %p', (limit) => {
      expect(() => getGitLog(undefined, limit)).toThrow('Invalid commit limit');
      expect(() => validateGitLog(undefined, limit)).toThrow('Invalid commit limit');
    });

    it('accepts a positive integer limit and parses controlled Git output', () => {
      execFileSync.mockReturnValue(
        'abc123\nTest Author\ntest@example.com\nfeat: test commit\n---END-COMMIT---\n'
      );
      expect(getGitLog(undefined, 1)).toEqual([
        {
          hash: 'abc123',
          author: 'Test Author',
          email: 'test@example.com',
          message: 'feat: test commit',
        },
      ]);
      expect(execFileSync).toHaveBeenCalledWith(
        'git',
        ['log', expect.stringContaining('--format='), '-n', '1'],
        { encoding: 'utf8', stdio: 'pipe' }
      );
    });
  });

  describe('validateCommit', () => {
    it('validates proper feat commit', () => {
      const result = validateCommit('feat: add new feature');

      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('validates commit with scope', () => {
      const result = validateCommit('fix(auth): resolve login issue');

      expect(result.valid).toBe(true);
      expect(result.parsed.scope).toBe('auth');
    });

    it('validates all commit types', () => {
      const types = ['feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'chore'];

      types.forEach((type) => {
        const result = validateCommit(`${type}: description`);
        expect(result.valid).toBe(true);
      });
    });

    it('rejects invalid format', () => {
      const result = validateCommit('this is not a valid commit');

      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('rejects missing type', () => {
      const result = validateCommit(': description');

      expect(result.valid).toBe(false);
    });

    it('rejects missing description', () => {
      const result = validateCommit('feat:');

      expect(result.valid).toBe(false);
    });

    it('validates commit with body', () => {
      const message = `feat: add feature

This is a longer description.
It can span multiple lines.`;

      const result = validateCommit(message);

      expect(result.valid).toBe(true);
    });

    it('validates breaking change notation', () => {
      const result = validateCommit('feat!: major update');

      expect(result.valid).toBe(true);
      expect(result.parsed.isBreaking).toBe(true);
    });

    it('validates BREAKING CHANGE footer', () => {
      const message = `feat: update API

BREAKING CHANGE: endpoint changed`;

      const result = validateCommit(message);

      expect(result.valid).toBe(true);
      expect(result.parsed.isBreaking).toBe(true);
    });
  });
});
