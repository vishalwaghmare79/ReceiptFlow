import type { Message } from "@receiptflow/platform";
import { db } from "../db.js";

const BATCH_SIZE = 20;

// Sends waiting events in the order they were saved, and returns how many were sent.
// If the process stops after sending but before saving that, the event is sent again. Readers must
// therefore ignore an eventId they have already handled.
export const sendWaitingEvents = (send: (message: Message) => Promise<void>) =>
  db.$transaction(
    async (tx) => {
      // Only one API server sends at a time, which keeps the order.
      const [lock] = await tx.$queryRaw<{ taken: boolean }[]>`SELECT pg_try_advisory_xact_lock(2) AS taken`;
      if (!lock?.taken) return 0;

      const events = await tx.outboxEvent.findMany({
        where: { sentAt: null },
        orderBy: { id: "asc" },
        take: BATCH_SIZE,
      });
      let sent = 0;
      try {
        for (const event of events) {
          await send({ topic: event.topic, key: event.key, value: JSON.stringify(event.payload) });
          sent += 1;
        }
      } catch (error) {
        // Without any progress, the caller needs to know why. Otherwise the ones that were sent are saved first.
        if (sent === 0) throw error;
      }
      const ids = events.slice(0, sent).map((event) => event.id);
      await tx.outboxEvent.updateMany({ where: { id: { in: ids } }, data: { sentAt: new Date() } });
      return sent;
    },
    { timeout: 60_000 },
  );

// Kafka keeps events for 7 days, so an older one cannot come again.
export const removeOldEvents = () =>
  Promise.all([
    db.$executeRaw`DELETE FROM outbox WHERE sent_at < now() - interval '7 days'`,
    db.$executeRaw`DELETE FROM inbox WHERE handled_at < now() - interval '8 days'`,
  ]);

let wake: (() => void) | undefined;

// Skips the rest of the wait when a new event has just been saved.
export const wakeOutbox = () => wake?.();

export const waitForEvents = (ms: number) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      wake = undefined;
      resolve();
    }
    wake = done;
  });
