jest.mock('child_process', () => ({ execSync: jest.fn(), execFileSync: jest.fn() }));

const { execSync, execFileSync } = require('child_process');
const { generateEntriesFromCommits, parseArgs } = require('../changelog-cli');

describe('changelog-cli Git execution', () => {
  beforeEach(() => {
    execSync.mockReset();
    execFileSync.mockReset();
  });

  it.each(['--all', '-1', '-n'])('rejects option-like reference %s', (since) => {
    expect(() => generateEntriesFromCommits(since)).toThrow('Invalid git reference format');
    expect(execFileSync).not.toHaveBeenCalled();
    expect(execSync).not.toHaveBeenCalled();
  });

  it('passes a valid range and branch lookup as argument arrays', () => {
    execFileSync.mockImplementation((command, args) => {
      if (args[0] === 'log') {
        return 'abc123\nTest Author\ntest@example.com\nfeat: add thing\n---END-COMMIT---\n';
      }
      if (args[0] === 'branch') return 'fix/4146-example\n';
      throw new Error(`Unexpected Git call: ${command} ${args.join(' ')}`);
    });

    expect(generateEntriesFromCommits('origin/develop..HEAD').added).toHaveLength(1);
    expect(execFileSync).toHaveBeenCalledWith(
      'git',
      ['log', expect.stringContaining('--format='), 'origin/develop..HEAD'],
      { encoding: 'utf8', stdio: 'pipe' }
    );
    expect(execFileSync).toHaveBeenCalledWith('git', ['branch', '--show-current'], {
      encoding: 'utf8',
    });
    expect(execSync).not.toHaveBeenCalled();
  });

  it('parses a separate --since value literally', () => {
    expect(parseArgs(['generate', '--since', '-1']).options.since).toBe('-1');
  });
});
