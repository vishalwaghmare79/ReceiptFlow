import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { config } from "../config.js";

// Files are kept on disk for local use. Another service, such as S3, only needs these three functions.
const root = resolve(import.meta.dirname, "../../../..", config.STORAGE_DIR);

const pathOf = (key: string) => {
  const path = resolve(root, key);
  if (!path.startsWith(root + sep)) throw new Error("This file key points outside the storage folder");
  return path;
};

export const saveFile = async (key: string, data: Buffer) => {
  const path = pathOf(key);
  await mkdir(dirname(path), { recursive: true });
  // "wx" refuses to replace a file that is already there.
  await writeFile(path, data, { flag: "wx" });
};

export const readStoredFile = (key: string) => readFile(pathOf(key));

export const deleteFile = (key: string) => rm(pathOf(key), { force: true });
