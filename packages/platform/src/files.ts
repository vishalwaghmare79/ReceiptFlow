import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";

export interface FileStore {
  /** Refuses to replace a file that is already there. */
  save: (key: string, data: Buffer) => Promise<void>;
  /** Replaces the whole file at once, so readers never see half of it. */
  replace: (key: string, data: Buffer) => Promise<void>;
  /** Null when there is no such file. */
  read: (key: string) => Promise<Buffer | null>;
  remove: (key: string) => Promise<void>;
}

// Files are kept on disk for local use. Another place, such as S3, only needs these four functions.
export const createFileStore = (folder: string): FileStore => {
  const root = resolve(folder);

  const pathOf = (key: string) => {
    const path = resolve(root, key);
    if (!path.startsWith(root + sep)) throw new Error("This file key points outside the storage folder");
    return path;
  };
  const prepare = async (key: string) => {
    const path = pathOf(key);
    await mkdir(dirname(path), { recursive: true });
    return path;
  };

  return {
    save: async (key, data) => writeFile(await prepare(key), data, { flag: "wx" }),
    replace: async (key, data) => {
      const path = await prepare(key);
      await writeFile(`${path}.new`, data);
      await rename(`${path}.new`, path);
    },
    read: async (key) => {
      try {
        return await readFile(pathOf(key));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    remove: async (key) => rm(pathOf(key), { force: true }),
  };
};
