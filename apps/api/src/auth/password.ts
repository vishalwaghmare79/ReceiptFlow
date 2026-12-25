import { randomBytes } from "node:crypto";
import argon2 from "argon2";
import { z } from "zod";

export const newPassword = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(128, "Use at most 128 characters.");

// The library uses Argon2id by default. These are the minimum settings OWASP recommends for it.
const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export const hashPassword = (password: string) => argon2.hash(password, OPTIONS);

// Checked when the account does not exist, so both cases take the same time.
const decoy = hashPassword(randomBytes(32).toString("hex"));

export const checkPassword = async (hash: string | undefined, password: string) => {
  const matches = await argon2.verify(hash ?? (await decoy), password);
  return hash !== undefined && matches;
};

export const temporaryPassword = () => randomBytes(12).toString("base64url");
