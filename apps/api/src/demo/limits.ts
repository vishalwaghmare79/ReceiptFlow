/** Marks results that were prepared in advance, instead of read by an AI service. */
export const PREPARED = "prepared for the demo";

// The demo has its own spending limits, so changes to the real ones do not affect it.
import type { Category } from "../generated/prisma/client.js";

export const DEMO_LIMITS: Partial<Record<Category, number>> = { MEALS: 150_000, LODGING: 800_000 };
