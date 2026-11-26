import { parseNnHiddenFolders } from "./sources";

export interface NnFs {
  stat(path: string): Promise<{ mtime: number } | null>;
  read(path: string): Promise<string>;
}

/**
 * Mtime-gated reader for NN's data.json. Only a successful parse is cached:
 * a half-written file read within the same mtime millisecond is retried next call.
 */
export function createNnReader(fs: NnFs, path: string): () => Promise<string[] | null> {
  let cached: { mtime: number; list: string[] } | null = null;
  return async () => {
    const stat = await fs.stat(path);
    if (!stat) {
      cached = null;
      return null;
    }
    if (cached && cached.mtime === stat.mtime) return cached.list;
    const list = parseNnHiddenFolders(await fs.read(path));
    if (list !== null) cached = { mtime: stat.mtime, list };
    return list;
  };
}
