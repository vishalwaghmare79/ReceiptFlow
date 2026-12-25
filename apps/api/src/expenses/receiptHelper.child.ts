// Runs as a separate process, started by receiptHelper.ts. It opens files from users, so it loads nothing else:
// no database, no settings and no secrets.
import { prepareReceipt, RefusedReceipt } from "./prepareReceipt.js";
import type { HelperReply } from "./receiptHelper.js";

const STOP_AFTER_IDLE_MS = 60_000;

let idle = setTimeout(() => process.exit(0), STOP_AFTER_IDLE_MS);

const reply = async (file: Buffer): Promise<HelperReply> => {
  try {
    return { receipt: await prepareReceipt(file) };
  } catch (error) {
    return error instanceof RefusedReceipt ? { refused: error.message } : { failed: String(error) };
  }
};

process.on("message", (file: Buffer) => {
  clearTimeout(idle);
  void reply(file).then((result) => {
    process.send?.(result);
    idle = setTimeout(() => process.exit(0), STOP_AFTER_IDLE_MS);
  });
});

// The API has stopped.
process.on("disconnect", () => process.exit(0));
