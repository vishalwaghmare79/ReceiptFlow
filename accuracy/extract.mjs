// Takes 70 receipts out of the downloaded dataset. See README.md for how to get it.
// Needs one extra package, which the app itself does not use: npm install --no-save hyparquet
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { asyncBufferFromFile, parquetReadObjects } from "hyparquet";

const DATA = `${import.meta.dirname}/data`;
const COUNT = 70;

const file = await asyncBufferFromFile(`${DATA}/test.parquet`);
const rows = await parquetReadObjects({ file, utf8: false });

// The order comes from a hash, so it is the same every time and nobody can pick the easy ones.
const orderOf = (index) => createHash("sha256").update(`receiptflow accuracy ${index}`).digest("hex");
const picked = rows
  .map((_row, index) => index)
  .sort((a, b) => (orderOf(a) < orderOf(b) ? -1 : 1))
  .slice(0, COUNT);

mkdirSync(`${DATA}/receipts`, { recursive: true });
for (const [position, index] of picked.entries()) {
  const id = String(position + 1).padStart(2, "0");
  writeFileSync(`${DATA}/receipts/${id}.png`, rows[index].image.bytes);
}
console.log(`Saved ${picked.length} of ${rows.length} receipts.`);
