import { resolve } from "node:path";
import { createFileStore } from "@receiptflow/platform";
import { config } from "../config.js";

export const files = createFileStore(resolve(import.meta.dirname, "../../../..", config.STORAGE_DIR));
