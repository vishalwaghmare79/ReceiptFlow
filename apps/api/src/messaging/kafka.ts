import { createMessaging } from "@receiptflow/platform";
import { config } from "../config.js";

export const messaging = createMessaging({
  clientId: "receiptflow-api",
  brokers: config.KAFKA_BROKERS,
  prefix: config.TOPIC_PREFIX,
});
