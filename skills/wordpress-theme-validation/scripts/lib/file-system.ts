/**
 * File access, injected so tests never touch the disk.
 */
import { lstatSync, readdirSync, readFileSync } from 'node:fs';

export interface DirEntry {
  name: string;
  isDirectory: boolean;
  /** True for a symlink. The theme reader never follows one. */
  isSymbolicLink?: boolean;
}

/** What a path is, without following a symlink. */
export type FileKind = 'file' | 'directory' | 'symlink' | 'missing';

export interface FileSystem {
  /** The file's text, or undefined when it is missing. Throws when it exists but cannot be read. */
  readText(path: string): string | undefined;
  /** The folder's entries, or an empty list when it is missing. Throws when it exists but cannot be listed. */
  listDir(path: string): DirEntry[];
  /** The path's own kind; a symlink is reported as such, not followed. */
  kind(path: string): FileKind;
}

/* v8 ignore start -- the real file system, used only from the command line */
export class NodeFileSystem implements FileSystem {
  readText(path: string): string | undefined {
    try {
      return readFileSync(path, 'utf8');
    } catch (error) {
      // A missing optional file is normal; anything else must not be skipped silently.
      if ((error as { code?: string }).code === 'ENOENT') return undefined;
      throw new Error(`Cannot read ${path}: ${(error as Error).message}`, { cause: error });
    }
  }

  listDir(path: string): DirEntry[] {
    try {
      return readdirSync(path, { withFileTypes: true }).map((entry) => ({
        name: entry.name,
        isDirectory: entry.isDirectory(),
        isSymbolicLink: entry.isSymbolicLink(),
      }));
    } catch (error) {
      // A missing (or non-directory) optional folder is normal; an unreadable one is not.
      const code = (error as { code?: string }).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') return [];
      throw new Error(`Cannot list ${path}: ${(error as Error).message}`, { cause: error });
    }
  }

  kind(path: string): FileKind {
    try {
      const stats = lstatSync(path);
      return stats.isSymbolicLink() ? 'symlink' : stats.isDirectory() ? 'directory' : 'file';
    } catch {
      return 'missing';
    }
  }
}
/* v8 ignore stop */
