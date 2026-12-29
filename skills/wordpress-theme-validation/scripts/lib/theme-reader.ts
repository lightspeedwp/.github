/**
 * Loads a block theme's files into a Theme model through an injected FileSystem.
 */
import { basename, join } from 'node:path';
import type { FileSystem } from './file-system';
import { fileHeaders } from './text';
import type { JsonFile, PatternFile, Theme, ThemeFile, ValidationConfig } from './types';

/** Folders never entered: dependencies, builds and tooling hold other projects' files. */
const SKIP_DIRS = new Set([
  'node_modules',
  'vendor',
  'build',
  'dist',
  'coverage',
  '.git',
  'test',
  'tests',
]);

export const CONFIG_FILE = '.theme-validation.json';

export class ThemeReader {
  constructor(private readonly fs: FileSystem) {}

  read(root: string): Theme {
    const config = this.config(root);
    const styleCss = this.file(root, 'style.css');
    const headerDomain = styleCss ? fileHeaders(styleCss.text)['Text Domain'] : undefined;
    const textDomain = config.textDomain ?? (headerDomain || undefined) ?? basename(root);
    const themeJsonText = this.readFile(root, 'theme.json');

    return {
      root,
      config,
      textDomain,
      namespace: config.namespace ?? textDomain,
      styleCss,
      themeJson: themeJsonText === undefined ? undefined : this.json('theme.json', themeJsonText),
      partials: this.walk(root, 'styles', /\.json$/).map((file) => this.json(file.path, file.text)),
      templates: this.walk(root, 'templates', /\.html$/),
      parts: this.walk(root, 'parts', /\.html$/),
      patterns: this.walk(root, 'patterns', /\.php$/).map((file) => this.pattern(file)),
      php: [
        ...['functions.php'].flatMap((name) => this.file(root, name) ?? []),
        ...this.walk(root, 'inc', /\.php$/),
      ],
    };
  }

  private config(root: string): ValidationConfig {
    // The no-symlink policy applies here too: the allow-list decides what is reported.
    const text = this.readFile(root, CONFIG_FILE);
    if (text === undefined) {
      return {};
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch (error) {
      throw new Error(`${CONFIG_FILE} is not valid JSON: ${(error as Error).message}`, {
        cause: error,
      });
    }
    return this.validateConfig(raw);
  }

  /** Rejects shapes that would fail later, outside the CLI's error handler. */
  private validateConfig(raw: unknown): ValidationConfig {
    const fail = (message: string): never => {
      throw new Error(`${CONFIG_FILE} ${message}`);
    };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      fail('must be a JSON object.');
    }
    const config = raw as Record<string, unknown>;
    for (const key of ['textDomain', 'namespace'] as const) {
      if (config[key] !== undefined && typeof config[key] !== 'string') {
        fail(`"${key}" must be a string.`);
      }
    }
    if (
      config.blockNamespaces !== undefined &&
      (!Array.isArray(config.blockNamespaces) ||
        config.blockNamespaces.some((name) => typeof name !== 'string'))
    ) {
      fail('"blockNamespaces" must be an array of strings.');
    }
    if (config.allow !== undefined) {
      if (!Array.isArray(config.allow)) {
        fail('"allow" must be an array.');
      }
      (config.allow as unknown[]).forEach((entry, index) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          fail(`"allow[${index}]" must be an object.`);
        }
        const item = entry as Record<string, unknown>;
        if (typeof item.check !== 'string') {
          fail(`"allow[${index}].check" must be a string.`);
        }
        if (typeof item.file !== 'string') {
          fail(`"allow[${index}].file" must be a string.`);
        }
        for (const key of ['path', 'reason'] as const) {
          if (item[key] !== undefined && typeof item[key] !== 'string') {
            fail(`"allow[${index}].${key}" must be a string.`);
          }
        }
        if (
          item.max !== undefined &&
          (typeof item.max !== 'number' || !Number.isSafeInteger(item.max) || item.max < 0)
        ) {
          fail(`"allow[${index}].max" must be a non-negative integer.`);
        }
      });
    }
    return config as ValidationConfig;
  }

  private file(root: string, path: string): ThemeFile | undefined {
    const text = this.readFile(root, path);
    return text === undefined ? undefined : { path, text };
  }

  /** A file inside the theme; a symlink is never followed, so it cannot escape the theme. */
  private readFile(root: string, path: string): string | undefined {
    const full = join(root, path);
    if (this.fs.kind(full) === 'symlink') {
      // Report it, rather than letting a later check call the file missing.
      throw new Error(
        `${path} is a symlink; the theme validator does not follow symlinks. Replace it with a regular file.`
      );
    }
    return this.fs.readText(full);
  }

  private json(path: string, text: string): JsonFile {
    try {
      return { path, text, json: JSON.parse(text) };
    } catch (error) {
      return { path, text, json: undefined, parseError: (error as Error).message };
    }
  }

  private pattern(file: ThemeFile): PatternFile {
    return { ...file, headers: fileHeaders(file.text) };
  }

  /** Theme-relative files under `dir` whose name matches, in path order. */
  private walk(root: string, dir: string, pattern: RegExp): ThemeFile[] {
    const found: ThemeFile[] = [];
    const visit = (relative: string): void => {
      const kind = this.fs.kind(join(root, relative));
      // Never open or descend into a symlinked directory; a scan folder must not vanish.
      if (kind === 'symlink') {
        if (relative === dir) {
          throw new Error(
            `${relative}/ is a symlink; the theme validator does not follow symlinks.`
          );
        }
        return;
      }
      for (const entry of this.fs.listDir(join(root, relative))) {
        const path = `${relative}/${entry.name}`;
        // A symlink can point outside the theme, so it is never eligible.
        if (entry.isSymbolicLink) {
          continue;
        }
        if (entry.isDirectory) {
          if (!SKIP_DIRS.has(entry.name)) {
            visit(path);
          }
        } else if (entry.isFile !== false && pattern.test(entry.name)) {
          // A special file (a pipe) could block a read, so only regular files are read.
          const text = this.fs.readText(join(root, path));
          if (text !== undefined) {
            found.push({ path, text });
          }
        }
      }
    };
    visit(dir);
    return found.sort((a, b) => a.path.localeCompare(b.path));
  }
}
