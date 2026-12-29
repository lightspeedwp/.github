/**
 * Finds a pinned theme.json schema on disk, so validation never needs the network.
 */
import { join } from 'node:path';
import type { SchemaSource } from './checks/theme-json';
import type { FileSystem } from './file-system';

export class BundledSchemaSource implements SchemaSource {
  /**
   * @param dir      Folder of pinned schemas named theme-wp-<version>.json.
   * @param override A schema file used for every URL (the --schema option).
   */
  constructor(
    private readonly fs: FileSystem,
    private readonly dir: string,
    private readonly override?: string
  ) {}

  load(url: string): Record<string, unknown> | undefined {
    const version = url.match(/schemas\.wp\.org\/(?:wp\/)?([\w.]+)\/theme\.json$/)?.[1];
    const path =
      this.override ?? (version ? join(this.dir, `theme-wp-${version}.json`) : undefined);
    const text = path ? this.fs.readText(path) : undefined;
    if (text === undefined) {
      if (this.override) {
        // An explicit override that cannot be read is an input error, not a warning.
        throw new Error(`Cannot read the schema file ${this.override}.`);
      }
      return undefined;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new Error(`The schema file ${path} is not valid JSON: ${(error as Error).message}`, {
        cause: error,
      });
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`The schema file ${path} is not a JSON object.`);
    }
    return parsed as Record<string, unknown>;
  }

  /** True when --schema supplied the schema, so the 7.1 adaptation must not apply. */
  isOverride(): boolean {
    return this.override !== undefined;
  }
}
