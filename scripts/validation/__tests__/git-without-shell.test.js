/**
 * Guards the scripts that pass a git ref to `git log`: the ref must reach git
 * as one argument, never through a shell, and must not be readable as an option.
 */

const { getGitLog } = require('../validate-conventional-commits');
const { generateEntriesFromCommits } = require('../../agents/includes/changelog-cli');

describe('git refs passed to git log', () => {
  const hostileRefs = ['--output=/tmp/should-not-exist', '-n1', 'HEAD; echo injected', '$(id)'];

  it.each(hostileRefs)('getGitLog rejects %s', (ref) => {
    expect(() => getGitLog(ref)).toThrow('Invalid git reference format');
  });

  it.each(hostileRefs)('generateEntriesFromCommits rejects %s', (ref) => {
    expect(() => generateEntriesFromCommits(ref)).toThrow('Invalid git reference format');
  });

  it.each([0, -1, 1.5, 'abc'])('getGitLog rejects the commit limit %s', (limit) => {
    expect(() => getGitLog(undefined, limit)).toThrow('Invalid commit limit');
  });

  it('getGitLog still reads recent commits for a valid limit', () => {
    expect(Array.isArray(getGitLog(undefined, 1))).toBe(true);
  });
});
