import { TOPICS } from "@receiptflow/events";
import type { Producer } from "@receiptflow/platform";
import { handleResult, RESULT_TOPICS } from "./expenses/results.js";
import { removeOldDemos, releaseStuckExpenses } from "./expenses/service.js";
import { logger } from "./logger.js";
import { messaging } from "./messaging/kafka.js";
import { removeOldEvents, sendWaitingEvents, waitForEvents, wakeOutbox } from "./messaging/outbox.js";

const CHECK_EVERY_MS = 1_000;
const RETRY_AFTER_MS = 5_000;
const TIDY_EVERY_MS = 30_000;

// Runs beside the API. When Kafka is down, uploads still work and their events wait here until it returns.
export const startBackgroundWork = () => {
  let stopping = false;
  let failing = false;
  let stopConsumer: (() => Promise<void>) | undefined;

  // One loop connects everything. Once started, the consumer reconnects by itself.
  const work = async () => {
    let producer: Producer | undefined;
    while (!stopping) {
      try {
        if (!producer) {
          await messaging.createTopics(TOPICS);
          producer = await messaging.connectProducer();
        }
        stopConsumer ??= await messaging.startConsumer("api", RESULT_TOPICS, handleResult);
        const sent = await sendWaitingEvents(producer.send);
        if (failing) logger.info("Kafka works again");
        failing = false;
        if (sent === 0) await waitForEvents(CHECK_EVERY_MS);
      } catch (error) {
        // Logged once, not every few seconds for as long as the problem lasts.
        if (!failing) logger.error({ err: error }, "Kafka could not be used. Trying again until it works");
        failing = true;
        await producer?.disconnect().catch(() => undefined);
        producer = undefined;
        await waitForEvents(RETRY_AFTER_MS);
      }
    }
    await stopConsumer?.();
    await producer?.disconnect();
  };

  const tidy = () => {
    Promise.all([releaseStuckExpenses(), removeOldEvents(), removeOldDemos()]).catch((error: unknown) =>
      logger.error({ err: error }, "Tidying up failed"),
    );
  };

  const working = work();
  tidy();
  const timer = setInterval(tidy, TIDY_EVERY_MS);

  return async () => {
    stopping = true;
    clearInterval(timer);
    wakeOutbox();
    await working;
  };
};
