import { KafkaJS } from "@confluentinc/kafka-javascript";

export interface Message {
  topic: string;
  key: string;
  value: string;
}
export type Handler = (message: Message) => Promise<void>;

interface Options {
  clientId: string;
  brokers: string;
  /** Keeps test events apart from real ones on the same broker. */
  prefix: string;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
// Longer than the slowest message can take. After this, Kafka gives the work to another worker.
const LONGEST_JOB_MS = 10 * 60 * 1000;

export const createMessaging = ({ clientId, brokers, prefix }: Options) => {
  const kafka = new KafkaJS.Kafka({
    kafkaJS: { clientId, brokers: brokers.split(","), logLevel: KafkaJS.logLevel.NOTHING },
  });

  // Safe to run every time a service starts: topics that already exist are left as they are.
  const createTopics = async (topics: string[]) => {
    const admin = kafka.admin();
    await admin.connect();
    try {
      await admin.createTopics({
        topics: topics.map((topic) => ({
          topic: prefix + topic,
          numPartitions: 3,
          replicationFactor: 1,
          configEntries: [{ name: "retention.ms", value: String(WEEK_MS) }],
        })),
      });
    } finally {
      await admin.disconnect();
    }
  };

  const connectProducer = async () => {
    // Kafka must have stored the event before it counts as sent, and its own retries never add a copy.
    const producer = kafka.producer({
      kafkaJS: { acks: -1, idempotent: true },
      "message.timeout.ms": 10_000,
    });
    await producer.connect();
    return {
      send: async ({ topic, key, value }: Message) => {
        await producer.send({ topic: prefix + topic, messages: [{ key, value }] });
      },
      disconnect: () => producer.disconnect(),
    };
  };

  /**
   * Gives each message to the handler, one at a time. A message counts as done only after the handler
   * finishes. If the handler throws, or the process stops, the same message comes again.
   */
  const startConsumer = async (group: string, topics: string[], handler: Handler) => {
    const consumer = kafka.consumer({
      kafkaJS: {
        groupId: prefix + group,
        fromBeginning: true,
        autoCommit: false,
        // After a crash, the next worker can start once Kafka gives up on the old one.
        sessionTimeout: 10_000,
        heartbeatInterval: 3_000,
      },
      "max.poll.interval.ms": LONGEST_JOB_MS,
    });
    await consumer.connect();
    await consumer.subscribe({ topics: topics.map((topic) => prefix + topic) });
    await consumer.run({
      eachMessage: async ({ topic, partition, message }) => {
        await handler({
          topic: topic.slice(prefix.length),
          key: message.key?.toString() ?? "",
          value: message.value?.toString() ?? "",
        });
        await consumer.commitOffsets([{ topic, partition, offset: String(BigInt(message.offset) + 1n) }]);
      },
    });
    return () => consumer.disconnect();
  };

  return { createTopics, connectProducer, startConsumer };
};

export type Messaging = ReturnType<typeof createMessaging>;
export type Producer = Awaited<ReturnType<Messaging["connectProducer"]>>;
