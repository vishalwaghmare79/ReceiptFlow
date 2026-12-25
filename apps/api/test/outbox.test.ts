import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, test } from "vitest";
import { db } from "../src/db.js";
import { connectProducer, createTopics, kafka, topicName, type Message } from "../src/messaging/kafka.js";
import { removeOldEvents, sendWaitingEvents } from "../src/messaging/outbox.js";
import { emptyDatabase } from "./helpers.js";

const TOPIC = "receipt.uploaded.v1";

beforeEach(emptyDatabase);
afterAll(() => db.$disconnect());

const addEvents = async (...keys: string[]) => {
  for (const key of keys) {
    await db.outboxEvent.create({ data: { eventId: randomUUID(), topic: TOPIC, key, payload: { key } } });
  }
};
const waiting = async () =>
  (await db.outboxEvent.findMany({ where: { sentAt: null }, orderBy: { id: "asc" } })).map(
    (event) => event.key,
  );

test("events are sent once, in the order they were saved", async () => {
  await addEvents("a", "b", "c");
  const sent: string[] = [];
  const send = async ({ key }: Message) => void sent.push(key);
  expect(await sendWaitingEvents(send)).toBe(3);
  expect(await sendWaitingEvents(send)).toBe(0);
  expect(sent).toEqual(["a", "b", "c"]);
});

test("when Kafka is down nothing is lost, and sending continues where it stopped", async () => {
  await addEvents("a", "b", "c");
  const sent: string[] = [];
  let failOn = "a";
  const send = async ({ key }: Message) => {
    if (key === failOn) throw new Error("Kafka is down");
    sent.push(key);
  };
  await expect(sendWaitingEvents(send)).rejects.toThrow("Kafka is down");
  expect(await waiting()).toEqual(["a", "b", "c"]);

  failOn = "b";
  expect(await sendWaitingEvents(send)).toBe(1);
  expect(await waiting()).toEqual(["b", "c"]);

  failOn = "";
  expect(await sendWaitingEvents(send)).toBe(2);
  expect(sent).toEqual(["a", "b", "c"]);
});

test("two API servers never send the same waiting event at the same time", async () => {
  await addEvents("a", "b");
  const sent: string[] = [];
  const send = async ({ key }: Message) => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    sent.push(key);
  };
  const counts = await Promise.all([sendWaitingEvents(send), sendWaitingEvents(send)]);
  expect(counts.sort()).toEqual([0, 2]);
  expect(sent).toEqual(["a", "b"]);
});

test("only events sent more than a week ago are tidied away", async () => {
  await addEvents("waiting", "recent", "old");
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
  await db.outboxEvent.updateMany({ where: { key: "waiting" }, data: { createdAt: daysAgo(30) } });
  await db.outboxEvent.updateMany({ where: { key: "recent" }, data: { sentAt: daysAgo(6) } });
  await db.outboxEvent.updateMany({ where: { key: "old" }, data: { sentAt: daysAgo(8) } });
  await removeOldEvents();
  const left = await db.outboxEvent.findMany({ orderBy: { id: "asc" } });
  expect(left.map((event) => event.key)).toEqual(["waiting", "recent"]);
});

test("a real event reaches Kafka and can be read back", { timeout: 40_000 }, async () => {
  await createTopics();
  await createTopics();
  const key = randomUUID();
  await addEvents(key);
  const producer = await connectProducer();
  await sendWaitingEvents(producer.send);
  await producer.disconnect();

  const consumer = kafka.consumer({ kafkaJS: { groupId: `test-${key}`, fromBeginning: true } });
  await consumer.connect();
  await consumer.subscribe({ topics: [topicName(TOPIC)] });
  try {
    const value = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The event did not arrive")), 30_000);
      void consumer.run({
        eachMessage: async ({ message }) => {
          if (message.key?.toString() !== key) return;
          clearTimeout(timer);
          resolve(message.value?.toString() ?? "");
        },
      });
    });
    expect(JSON.parse(value)).toEqual({ key });
  } finally {
    await consumer.disconnect();
  }
});
