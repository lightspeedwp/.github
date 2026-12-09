/**
 * File access, injected so tests never touch the disk.
 */
import { readdirSync, readFileSync } from 'node:fs';

export interface DirEntry {
  name: string;
  isDirectory: boolean;
}

export interface FileSystem {
  /** The file's text, or undefined when it is missing. Throws when it exists but cannot be read. */
  readText(path: string): string | undefined;
  /** The folder's entries, or an empty list when it is missing. Throws when it exists but cannot be listed. */
  listDir(path: string): DirEntry[];
}

/* v8 ignore start -- the real file system, used only from the command line */
export class NodeFileSystem implements FileSystem {
  readText(path: string): string | undefined {
    try {
      return readFileSync(path, 'utf8');
    } catch (error) {
      // A missing optional file is normal; anything else must not be skipped silently.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw new Error(`Cannot read ${path}: ${(error as Error).message}`, { cause: error });
    }
  }

  listDir(path: string): DirEntry[] {
    try {
      return readdirSync(path, { withFileTypes: true }).map((entry) => ({
        name: entry.name,
        isDirectory: entry.isDirectory(),
      }));
    } catch (error) {
      // A missing optional directory is normal; an unreadable one must be reported.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw new Error(`Cannot list ${path}: ${(error as Error).message}`, { cause: error });
    }
  }
}
/* v8 ignore stop */
