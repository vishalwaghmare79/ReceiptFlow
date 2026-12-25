import { setTimeout as wait } from "node:timers/promises";
import { RECEIPT_UPLOADED, TOPICS } from "@receiptflow/events";
import { createFileStore, createMessaging } from "@receiptflow/platform";
import { pino } from "pino";
import { createUploadHandler } from "./handleUpload.js";
import { createModel } from "./model.js";
import { readReceipt } from "./readReceipt.js";
import { readSettings } from "./settings.js";

const RETRY_AFTER_MS = 5_000;

const log = pino();
const settings = readSettings();
const model = createModel(settings);
const messaging = createMessaging({
  clientId: "receiptflow-ai-worker",
  brokers: settings.KAFKA_BROKERS,
  prefix: settings.TOPIC_PREFIX,
});

const start = async () => {
  await messaging.createTopics(TOPICS);
  const producer = await messaging.connectProducer();
  const handler = createUploadHandler({
    files: createFileStore(settings.STORAGE_DIR),
    read: model && ((file, mimeType) => readReceipt(model, file, mimeType)),
    send: producer.send,
    wait,
    log,
  });
  const stopConsumer = await messaging.startConsumer("ai-worker", [RECEIPT_UPLOADED], handler);
  return async () => {
    await stopConsumer();
    await producer.disconnect();
  };
};

// Kafka may start later than this service.
let stop: (() => Promise<void>) | undefined;
while (!stop) {
  try {
    stop = await start();
  } catch (error) {
    log.error({ reason: (error as Error).message }, "Kafka is not ready. Trying again");
    await wait(RETRY_AFTER_MS);
  }
}

if (model) log.info({ provider: settings.AI_PROVIDER, model: settings.AI_MODEL }, "AI worker ready");
else log.warn("AI worker ready, but AI_API_KEY is empty, so receipts must be typed by hand");

const shutDown = () => void stop().finally(() => process.exit(0));
process.on("SIGTERM", shutDown);
process.on("SIGINT", shutDown);
