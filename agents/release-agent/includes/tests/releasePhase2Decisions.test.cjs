/**
 * Decision tests for Phase 2 (#4195): pure decision functions, no Git or gh.
 * Author: LightSpeed Team
 * Date: 2026-12-14
 * Related: agents/release-agent/release.agent.js
 */
const { describe, it } = require('node:test');
const { strict: assert } = require('node:assert');

const agent = require('../../release.agent.js');

// The same merged-PR shape the integration suite templates: decisions read it.

const MERGED_PR = {
  number: 10,
  title: 'chore: Release v1.1.0',
  state: 'MERGED',
  mergedAt: '2026-12-04T10:00:00Z',
  mergeCommit: { oid: '__MERGE__' },
  headRefOid: 'abc',
  headRefName: 'release/1.1.0',
  baseRefName: 'develop',
  headRepository: { nameWithOwner: 'x/y' },
  url: 'https://github.com/x/y/pull/10',
  statusCheckRollup: [
    { __typename: 'CheckRun', name: 'tests', status: 'COMPLETED', conclusion: 'SUCCESS' },
  ],
};

describe('releasePhase2 decisions', () => {
  it('refuses readiness on an unmerged PR, red CI or a version mismatch', () => {
    const base = { pr: MERGED_PR, version: '1.1.0', repoVersion: '1.1.0' };
    assert.equal(agent.decidePhase2Readiness(base).ready, true);

    const unmerged = agent.decidePhase2Readiness({
      ...base,
      pr: { ...MERGED_PR, state: 'OPEN', mergedAt: null },
    });
    assert.equal(unmerged.ready, false);
    assert.match(unmerged.errors.join(' '), /not merged/);

    const red = agent.decidePhase2Readiness({
      ...base,
      pr: {
        ...MERGED_PR,
        statusCheckRollup: [{ name: 'lint', status: 'COMPLETED', conclusion: 'FAILURE' }],
      },
    });
    assert.match(red.errors.join(' '), /CI is red/);

    const mismatch = agent.decidePhase2Readiness({ ...base, repoVersion: '1.0.0' });
    assert.match(mismatch.errors.join(' '), /VERSION is 1\.0\.0/);

    const noResults = agent.decidePhase2Readiness({ ...base, integrationChecks: [] });
    assert.match(noResults.errors.join(' '), /No CI results/);
    const emptyRollup = agent.decidePhase2Readiness({
      ...base,
      pr: { ...MERGED_PR, statusCheckRollup: [] },
    });
    assert.equal(emptyRollup.ready, false);
    assert.match(emptyRollup.errors.join(' '), /No CI results/);
    const redHead = agent.decidePhase2Readiness({
      ...base,
      integrationChecks: [{ name: 'lint', status: 'COMPLETED', conclusion: 'FAILURE' }],
    });
    assert.match(redHead.errors.join(' '), /CI is red on the integration head/);
    const pendingHead = agent.decidePhase2Readiness({
      ...base,
      integrationChecks: [{ name: 'tests', status: 'IN_PROGRESS', conclusion: null }],
    });
    assert.equal(pendingHead.ready, false);
    assert.match(
      pendingHead.errors.join(' '),
      /CI is still running on the integration head: tests/
    );
  });

  it('refuses an integration head where no check actually succeeded', () => {
    const skipped = agent.decidePhase2Readiness({
      pr: MERGED_PR,
      version: '1.1.0',
      repoVersion: '1.1.0',
      integrationChecks: [{ name: 'tests', status: 'COMPLETED', conclusion: 'SKIPPED' }],
    });
    assert.equal(skipped.ready, false);
    assert.match(skipped.errors.join(' '), /No CI check actually succeeded/);
    // One real success next to the skipped one is enough.
    const mixed = agent.decidePhase2Readiness({
      pr: MERGED_PR,
      version: '1.1.0',
      repoVersion: '1.1.0',
      integrationChecks: [
        { name: 'tests', status: 'COMPLETED', conclusion: 'SKIPPED' },
        { name: 'lint', status: 'COMPLETED', conclusion: 'SUCCESS' },
      ],
    });
    assert.equal(mixed.ready, true, mixed.errors.join(' '));
  });

  it('requires configured checks but not pull-request-only ones', () => {
    const integrationChecks = [{ name: 'lint', status: 'COMPLETED', conclusion: 'SUCCESS' }];
    assert.deepEqual(agent.expectedReleaseChecks(['release-gate'], integrationChecks), [
      'release-gate',
      'lint',
    ]);
    const summary = agent.summariseChecks(integrationChecks, ['lint', 'release-gate']);
    assert.deepEqual(summary.missing, ['release-gate']);

    const readiness = agent.decidePhase2Readiness({
      pr: MERGED_PR,
      version: '1.1.0',
      repoVersion: '1.1.0',
      integrationChecks,
      requiredChecks: ['release-gate'],
    });
    assert.equal(readiness.ready, false);
    assert.match(readiness.errors.join(' '), /missing on the integration head: release-gate/);

    // The release PR's own PR-only checks are not required on the integration commit.
    const portable = agent.decidePhase2Readiness({
      pr: MERGED_PR,
      version: '1.1.0',
      repoVersion: '1.1.0',
      integrationChecks,
    });
    assert.equal(portable.ready, true);
  });

  it('does not let a skipped check satisfy an explicitly required one', () => {
    const integrationChecks = [
      { name: 'tests', status: 'COMPLETED', conclusion: 'SKIPPED' },
      { name: 'lint', status: 'COMPLETED', conclusion: 'SUCCESS' },
    ];
    // A check the head reports may be skipped by repository policy...
    const optional = agent.decidePhase2Readiness({
      pr: MERGED_PR,
      version: '1.1.0',
      repoVersion: '1.1.0',
      integrationChecks,
    });
    assert.equal(optional.ready, true);
    // ...but an explicitly required one did not run.
    const required = agent.decidePhase2Readiness({
      pr: MERGED_PR,
      version: '1.1.0',
      repoVersion: '1.1.0',
      integrationChecks,
      requiredChecks: ['tests'],
    });
    assert.equal(required.ready, false);
    assert.match(
      required.errors.join(' '),
      /Required CI checks did not succeed on the integration head: tests/
    );
    // A neutral conclusion is not a success either.
    const neutral = agent.decidePhase2Readiness({
      pr: MERGED_PR,
      version: '1.1.0',
      repoVersion: '1.1.0',
      integrationChecks: [
        { name: 'lint', status: 'COMPLETED', conclusion: 'SUCCESS' },
        { name: 'tests', status: 'COMPLETED', conclusion: 'NEUTRAL' },
      ],
      requiredChecks: ['tests'],
    });
    assert.equal(neutral.ready, false);
    // The required-check rule names it, not just the general readiness gate.
    assert.match(
      neutral.errors.join(' '),
      /Required CI checks did not succeed on the integration head: tests/
    );
  });

  it('returns the summary of the head it gated', () => {
    const readiness = agent.decidePhase2Readiness({
      pr: {
        ...MERGED_PR,
        statusCheckRollup: [{ name: 'release-only', status: 'COMPLETED', conclusion: 'SUCCESS' }],
      },
      version: '1.1.0',
      repoVersion: '1.1.0',
      integrationChecks: [{ name: 'tests', status: 'COMPLETED', conclusion: 'SUCCESS' }],
      requiredChecks: ['tests'],
    });
    assert.equal(readiness.ready, true, readiness.errors.join(' '));
    // The summary describes the integration head, not the release PR rollup.
    assert.deepEqual(readiness.checks.pass, ['tests']);
  });

  it('checks required names against the selected CI source', () => {
    const pr = {
      ...MERGED_PR,
      statusCheckRollup: [{ name: 'tests', status: 'COMPLETED', conclusion: 'SUCCESS' }],
    };
    const missing = agent.decidePhase2Readiness({
      pr,
      version: '1.1.0',
      repoVersion: '1.1.0',
      requiredChecks: ['lint'],
    });
    assert.equal(missing.ready, false);
    assert.match(missing.errors.join(' '), /missing on the release head: lint/);

    const present = agent.decidePhase2Readiness({
      pr,
      version: '1.1.0',
      repoVersion: '1.1.0',
      requiredChecks: ['tests'],
    });
    assert.equal(present.ready, true);
  });

  it('classifies status contexts and check runs', () => {
    assert.equal(agent.classifyCheck({ state: 'SUCCESS' }), 'pass');
    assert.equal(agent.classifyCheck({ state: 'PENDING' }), 'pending');
    assert.equal(agent.classifyCheck({ state: 'ERROR' }), 'fail');
    assert.equal(agent.classifyCheck({ status: 'IN_PROGRESS', conclusion: null }), 'pending');
    assert.equal(agent.classifyCheck({ status: 'COMPLETED', conclusion: 'SKIPPED' }), 'pass');
    assert.equal(agent.classifyCheck({ status: 'COMPLETED', conclusion: 'CANCELLED' }), 'fail');
  });

  it('flags drift only when production is ahead', () => {
    assert.equal(agent.decideDrift({ productionAhead: 0 }).drifted, false);
    const drift = agent.decideDrift({ productionAhead: 2, commits: ['a', 'b'] });
    assert.equal(drift.drifted, true);
    assert.match(drift.message, /2 commit\(s\)/);
    assert.match(drift.resolution, /Merge main into develop/);
    assert.match(drift.resolution, /git merge refs\/remotes\/origin\/main/);
    assert.match(drift.resolution, /chore\/sync-main-into-develop/);
    assert.match(drift.resolution, /refs\/remotes\/origin\/develop/);
    assert.match(drift.resolution, /merge commit/);
    assert.match(drift.resolution, /pull request to develop/);
    assert.doesNotMatch(drift.resolution, /push origin develop/);
    const upstream = agent.decideDrift({ productionAhead: 1, remote: 'upstream' });
    assert.match(upstream.resolution, /git merge refs\/remotes\/upstream\/main/);
    assert.match(upstream.resolution, /pull request to develop/);
  });

  it('creates, pushes, reports or refuses a tag without ever moving it', () => {
    assert.equal(agent.decideTagAction({ tag: 'v1', targetCommit: 'a' }).action, 'create');
    assert.equal(
      agent.decideTagAction({ tag: 'v1', targetCommit: 'a', existingCommit: 'a' }).action,
      'push'
    );
    assert.equal(
      agent.decideTagAction({
        tag: 'v1',
        targetCommit: 'a',
        existingCommit: 'a',
        remoteCommit: 'a',
      }).action,
      'report'
    );
    const refused = agent.decideTagAction({
      tag: 'v1',
      targetCommit: 'a',
      existingCommit: 'b',
    });
    assert.equal(refused.action, 'refuse');
    assert.match(refused.message, /refusing to move/);
    const conflicting = agent.decideTagAction({
      tag: 'v1',
      targetCommit: 'a',
      existingCommit: 'a',
      remoteCommit: 'b',
    });
    assert.equal(conflicting.action, 'refuse');
    const lightweightRemote = agent.decideTagAction({
      tag: 'v1',
      targetCommit: 'a',
      remoteCommit: 'a',
      remoteAnnotated: false,
    });
    assert.equal(lightweightRemote.action, 'refuse');
    assert.match(lightweightRemote.message, /lightweight/);
  });
});
