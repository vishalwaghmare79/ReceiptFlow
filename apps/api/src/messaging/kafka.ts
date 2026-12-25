import { KafkaJS } from "@confluentinc/kafka-javascript";
import { TOPICS } from "@receiptflow/events";
import { config } from "../config.js";

export const topicName = (topic: string) => config.TOPIC_PREFIX + topic;

export const kafka = new KafkaJS.Kafka({
  kafkaJS: {
    clientId: "receiptflow-api",
    brokers: config.KAFKA_BROKERS.split(","),
    logLevel: KafkaJS.logLevel.NOTHING,
  },
});

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// Safe to run every time the API starts: topics that already exist are left as they are.
export const createTopics = async () => {
  const admin = kafka.admin();
  await admin.connect();
  try {
    await admin.createTopics({
      topics: TOPICS.map((topic) => ({
        topic: topicName(topic),
        numPartitions: 3,
        replicationFactor: 1,
        configEntries: [{ name: "retention.ms", value: String(WEEK_MS) }],
      })),
    });
  } finally {
    await admin.disconnect();
  }
};

export interface Message {
  topic: string;
  key: string;
  value: string;
}

export const connectProducer = async () => {
  // Kafka must have stored the event before it counts as sent, and its own retries never add a copy.
  const producer = kafka.producer({
    kafkaJS: { acks: -1, idempotent: true },
    "message.timeout.ms": 10_000,
  });
  await producer.connect();
  return {
    send: async ({ topic, key, value }: Message) => {
      await producer.send({ topic: topicName(topic), messages: [{ key, value }] });
    },
    disconnect: () => producer.disconnect(),
  };
};
