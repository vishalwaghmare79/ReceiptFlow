import { createHash } from "node:crypto";
import { PDFDocument } from "@cantoo/pdf-lib";
import sharp from "sharp";

const MAX_PAGES = 5;
// The largest size the AI model reads at full detail.
const MAX_EDGE = 2576;
// Stops a small file that unpacks into a huge picture from using up the memory.
const MAX_PIXELS = 50_000_000;
const IMAGE_FORMATS = new Set(["jpeg", "png", "webp"]);

// Uses less than half the memory, for slightly slower pictures. That suits a small server.
sharp.cache(false);
sharp.concurrency(1);

// The message is shown to the person who uploaded the file.
export class RefusedReceipt extends Error {}

const refuse = (message: string) => new RefusedReceipt(message);

export interface PreparedReceipt {
  data: Buffer;
  mimeType: "image/jpeg" | "application/pdf";
  extension: "jpg" | "pdf";
  pageCount: number;
  hash: string;
}

const preparePdf = async (file: Buffer) => {
  // Some damaged files open, and only fail when their pages are read.
  const pageCount = await PDFDocument.load(file, { updateMetadata: false })
    .then((pdf) => pdf.getPageCount())
    .catch(() => 0);
  if (pageCount < 1) throw refuse("This PDF is empty, damaged or protected with a password.");
  if (pageCount > MAX_PAGES)
    throw refuse(`This PDF has ${pageCount} pages. The most allowed is ${MAX_PAGES}.`);
  return { data: file, mimeType: "application/pdf", extension: "pdf", pageCount } as const;
};

// Saving the picture again turns it the right way up and drops hidden details, such as where it was taken.
const prepareImage = async (file: Buffer) => {
  const image = sharp(file, { limitInputPixels: MAX_PIXELS });
  const format = await image.metadata().then(
    (details) => details.format,
    () => undefined,
  );
  if (!format || !IMAGE_FORMATS.has(format)) throw refuse("Choose a JPEG, PNG, WebP or PDF file.");
  const data = await image
    .rotate()
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 88 })
    .toBuffer()
    .catch(() => {
      throw refuse("This picture is damaged or too large to open.");
    });
  return { data, mimeType: "image/jpeg", extension: "jpg", pageCount: 1 } as const;
};

// The type is decided by the content. The file's name and stated type can say anything.
export const prepareReceipt = async (file: Buffer): Promise<PreparedReceipt> => {
  const isPdf = file.subarray(0, 5).toString("latin1") === "%PDF-";
  const prepared = await (isPdf ? preparePdf(file) : prepareImage(file));
  return { ...prepared, hash: createHash("sha256").update(file).digest("hex") };
};
