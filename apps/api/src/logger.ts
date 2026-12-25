import { pino } from "pino";
import { config } from "./config.js";

export const logger = pino({ enabled: config.NODE_ENV !== "test" });
