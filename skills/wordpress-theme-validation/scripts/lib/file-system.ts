/**
 * File access, injected so tests never touch the disk.
 */
import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';

export interface DirEntry {
  name: string;
  isDirectory: boolean;
  /** True for a regular file. A special file (a pipe, a device) is not one. */
  isFile?: boolean;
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
    let stats;
    try {
      stats = statSync(path);
    } catch (error) {
      // A missing optional file is normal; anything else must not be skipped silently.
      const code = (error as { code?: string }).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') return undefined;
      throw new Error(`Cannot read ${path}: ${(error as Error).message}`, { cause: error });
    }
    if (!stats.isFile()) {
      // A FIFO or device would block or mislead readFileSync; only regular files are read.
      throw new Error(`Cannot read ${path}: it is not a regular file.`);
    }
    try {
      return readFileSync(path, 'utf8');
    } catch (error) {
      throw new Error(`Cannot read ${path}: ${(error as Error).message}`, { cause: error });
    }
  }

  listDir(path: string): DirEntry[] {
    try {
      return readdirSync(path, { withFileTypes: true }).map((entry) => ({
        name: entry.name,
        isDirectory: entry.isDirectory(),
        isFile: entry.isFile(),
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
    } catch (error) {
      // Missing only when it truly cannot exist; a permission failure is an input error.
      const code = (error as { code?: string }).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') return 'missing';
      throw new Error(`Cannot inspect ${path}: ${(error as Error).message}`, { cause: error });
    }
  }
}
/* v8 ignore stop */
