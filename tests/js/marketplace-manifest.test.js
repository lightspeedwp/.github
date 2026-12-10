/**
 * Marketplace agent coverage (spec 028 T024, PR #4193).
 *
 * The marketplace entry lists the root agent profiles explicitly, so a profile that is
 * missing from the list is not installed with the plugin, and a stale entry points at a
 * file that no longer exists. Both are checked against `agents/` here, so the list cannot
 * drift from the canonical root layout.
 */

import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(__dirname, '../..');
const marketplacePath = path.join(repoRoot, '.claude-plugin/marketplace.json');
const agentsDir = path.join(repoRoot, 'agents');

const marketplace = JSON.parse(fs.readFileSync(marketplacePath, 'utf8'));
const listed = (marketplace.plugins ?? []).flatMap((plugin) => plugin.agents ?? []);
const rootProfiles = fs
  .readdirSync(agentsDir)
  .filter((file) => file.endsWith('.agent.md'))
  .sort();

describe('marketplace agent coverage', () => {
  it('lists every root agent profile exactly once', () => {
    expect(listed.map((entry) => entry.replace(/^\.\//, '')).sort()).toEqual(rootProfiles);
  });

  it('has no duplicate entries', () => {
    expect(new Set(listed).size).toBe(listed.length);
  });

  it('points every entry at an existing root profile', () => {
    for (const entry of listed) {
      expect(entry.startsWith('./')).toBe(true);
      expect(fs.existsSync(path.join(agentsDir, entry.slice(2)))).toBe(true);
    }
  });
});
