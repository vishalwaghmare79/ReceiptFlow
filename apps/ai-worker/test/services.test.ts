// Runs the real code for each AI service against a stand-in on this computer, so nothing is sent or paid for.
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, test } from "vitest";
import { createModel } from "../src/model.js";
import { PermanentError, readReceipt } from "../src/readReceipt.js";

const KEY = "secret-key-123";
const FILE = Buffer.from("pretend picture");
const ANSWER = JSON.stringify({
  merchant: " City Stationers ",
  purchasedOn: "2026-12-20",
  currency: "inr",
  total: "1,180.00",
  tax: "180",
  category: "OFFICE_SUPPLIES",
});

interface Seen {
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}

let close: (() => void) | undefined;
afterEach(() => close?.());

const standIn = async (status: number, reply: object) => {
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (part) => (body += part));
    req.on("end", () => {
      seen.push({ url: req.url ?? "", headers: req.headers, body });
      res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(reply));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  close = () => server.close();
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
};

const chatReply = {
  id: "1",
  object: "chat.completion",
  created: 1,
  model: "m",
  choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: ANSWER } }],
  usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
};

const SERVICES = [
  {
    AI_PROVIDER: "google",
    AI_MODEL: "gemini-3.5-flash-lite",
    path: "",
    keyHeader: "x-goog-api-key",
    keyValue: KEY,
    reply: {
      candidates: [{ content: { role: "model", parts: [{ text: ANSWER }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, totalTokenCount: 120 },
    },
  },
  {
    AI_PROVIDER: "anthropic",
    AI_MODEL: "claude-haiku-5-5",
    path: "",
    keyHeader: "x-api-key",
    keyValue: KEY,
    reply: {
      id: "1",
      type: "message",
      role: "assistant",
      model: "m",
      content: [{ type: "text", text: ANSWER }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 100, output_tokens: 20 },
    },
  },
  {
    AI_PROVIDER: "openai",
    AI_MODEL: "some-openai-model",
    path: "",
    keyHeader: "authorization",
    keyValue: `Bearer ${KEY}`,
    reply: {
      id: "1",
      object: "response",
      created_at: 1,
      status: "completed",
      model: "m",
      output: [
        {
          type: "message",
          id: "2",
          role: "assistant",
          status: "completed",
          content: [{ type: "output_text", text: ANSWER, annotations: [] }],
        },
      ],
      usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
    },
  },
  {
    AI_PROVIDER: "compatible",
    AI_MODEL: "some-other-model",
    path: "/v1",
    keyHeader: "authorization",
    keyValue: `Bearer ${KEY}`,
    reply: chatReply,
  },
] as const;

const modelFor = (service: (typeof SERVICES)[number], url: string) => {
  const model = createModel({ ...service, AI_API_KEY: KEY, AI_BASE_URL: url + service.path });
  if (!model) throw new Error("No model was created");
  return model;
};

for (const service of SERVICES) {
  test(`${service.AI_PROVIDER}: sends the key, picture and model, and understands the answer`, async () => {
    const { url, seen } = await standIn(200, service.reply);
    const reading = await readReceipt(modelFor(service, url), FILE, "image/jpeg");

    expect(reading).toMatchObject({ inputTokens: 100, outputTokens: 20 });
    expect(reading.fields).toEqual({
      merchant: "City Stationers",
      purchasedOn: "2026-12-20",
      currency: "INR",
      total: "1180.00",
      tax: "180.00",
      category: "OFFICE_SUPPLIES",
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.headers[service.keyHeader]).toBe(service.keyValue);
    expect(seen[0]!.url + seen[0]!.body).toContain(service.AI_MODEL);
    expect(seen[0]!.body).toContain(FILE.toString("base64"));
    expect(seen[0]!.body).toContain("purchasedOn");
    expect(seen[0]!.url).not.toContain(KEY);
  });

  test(`${service.AI_PROVIDER}: accepts PDF receipts`, async () => {
    const { url, seen } = await standIn(200, service.reply);
    await readReceipt(modelFor(service, url), FILE, "application/pdf");
    expect(seen[0]!.body).toContain(FILE.toString("base64"));
  });

  test(`${service.AI_PROVIDER}: a refused key is final, a busy service is not, and neither leaks the key`, async () => {
    const refused = await standIn(401, {
      error: { message: `bad key ${KEY}`, type: "authentication_error" },
    });
    const keyError = await readReceipt(modelFor(service, refused.url), FILE, "image/jpeg").catch(
      (e: unknown) => e,
    );
    expect(keyError).toBeInstanceOf(PermanentError);
    expect(String(keyError)).toMatch(/key was refused/);
    expect(JSON.stringify([keyError, (keyError as Error).stack])).not.toContain(KEY);
    close?.();

    for (const status of [429, 503]) {
      const busy = await standIn(status, { error: { message: "busy", type: "x" } });
      const error = await readReceipt(modelFor(service, busy.url), FILE, "image/jpeg").catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(PermanentError);
      close?.();
    }
  });
}

test("without a key there is no model, except for a service that may not need one", () => {
  const settings = { AI_MODEL: "m", AI_API_KEY: "", AI_BASE_URL: "" } as const;
  for (const AI_PROVIDER of ["google", "anthropic", "openai"] as const) {
    expect(createModel({ ...settings, AI_PROVIDER })).toBeNull();
  }
  expect(
    createModel({ ...settings, AI_PROVIDER: "compatible", AI_BASE_URL: "http://localhost:11434/v1" }),
  ).not.toBeNull();
});
