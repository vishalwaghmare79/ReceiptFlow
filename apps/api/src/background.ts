import { releaseStuckExpenses } from "./expenses/service.js";
import { logger } from "./logger.js";
import { connectProducer, createTopics } from "./messaging/kafka.js";
import { removeOldEvents, sendWaitingEvents, waitForEvents, wakeOutbox } from "./messaging/outbox.js";

const CHECK_EVERY_MS = 1_000;
const RETRY_AFTER_MS = 5_000;
const TIDY_EVERY_MS = 30_000;

// Runs beside the API. When Kafka is down, uploads still work and their events wait here until it returns.
export const startBackgroundWork = () => {
  let stopping = false;
  let failing = false;

  const sendEvents = async () => {
    let producer: Awaited<ReturnType<typeof connectProducer>> | undefined;
    while (!stopping) {
      try {
        if (!producer) {
          await createTopics();
          producer = await connectProducer();
        }
        const sent = await sendWaitingEvents(producer.send);
        if (failing) logger.info("Sending events works again");
        failing = false;
        if (sent === 0) await waitForEvents(CHECK_EVERY_MS);
      } catch (error) {
        // Logged once, not every few seconds for as long as the problem lasts.
        if (!failing) logger.error({ err: error }, "Events could not be sent. Trying again until it works");
        failing = true;
        await producer?.disconnect().catch(() => undefined);
        producer = undefined;
        await waitForEvents(RETRY_AFTER_MS);
      }
    }
    await producer?.disconnect();
  };

  const tidy = () => {
    Promise.all([releaseStuckExpenses(), removeOldEvents()]).catch((error: unknown) =>
      logger.error({ err: error }, "Tidying up failed"),
    );
  };

  const sending = sendEvents();
  tidy();
  const timer = setInterval(tidy, TIDY_EVERY_MS);

  return async () => {
    stopping = true;
    clearInterval(timer);
    wakeOutbox();
    await sending;
  };
};
