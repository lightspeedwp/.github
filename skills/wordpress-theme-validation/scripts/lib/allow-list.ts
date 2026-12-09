/**
 * Applies the theme's recorded debt (`allow` in .theme-validation.json) to findings.
 */
import { wildcard } from './text';
import type { AllowEntry, Finding } from './types';

export interface AllowResult {
  kept: Finding[];
  allowed: Finding[];
  /** Entries whose `max` was exceeded: the debt grew, so nothing they cover is allowed. */
  exceeded: { entry: AllowEntry; count: number }[];
  /** Entries that matched nothing: the debt was paid off and the entry can go. */
  unused: AllowEntry[];
}

export class AllowList {
  constructor(private readonly entries: AllowEntry[] = []) {}

  /**
   * @param ranChecks The checks that actually ran. An entry for a check that did not run
   *                  (because --only excluded it) is not reported as unused.
   */
  apply(findings: Finding[], ranChecks?: ReadonlySet<string>): AllowResult {
    const exceeded: AllowResult['exceeded'] = [];
    const unused: AllowEntry[] = [];
    const matchesByEntry = new Map<AllowEntry, Finding[]>();

    for (const entry of this.entries) {
      const file = wildcard(entry.file);
      const matches = findings.filter(
        (f) =>
          f.check === entry.check &&
          file.test(f.file) &&
          (entry.path === undefined || f.path === entry.path)
      );
      matchesByEntry.set(entry, matches);
      if (!matches.length) {
        if (!ranChecks || ranChecks.has(entry.check)) {
          unused.push(entry);
        }
      } else if (entry.max !== undefined && matches.length > entry.max) {
        exceeded.push({ entry, count: matches.length });
      }
    }

    // An exceeded entry blocks its findings even when another entry would allow them.
    const blocked = new Set<Finding>();
    for (const { entry } of exceeded) {
      matchesByEntry.get(entry)!.forEach((f) => blocked.add(f));
    }
    const allowedSet = new Set<Finding>();
    for (const [entry, matches] of matchesByEntry) {
      if (entry.max !== undefined && matches.length > entry.max) {
        continue;
      }
      matches.forEach((f) => {
        if (!blocked.has(f)) {
          allowedSet.add(f);
        }
      });
    }

    return {
      kept: findings.filter((f) => !allowedSet.has(f)),
      allowed: findings.filter((f) => allowedSet.has(f)),
      exceeded,
      unused,
    };
  }
}
