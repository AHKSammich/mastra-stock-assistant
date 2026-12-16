import { test } from "node:test";
import assert from "node:assert/strict";
import { Agent } from "@mastra/core/agent";
import { MastraLanguageModelV2Mock } from "@mastra/core/test-utils/llm-mock";
import { createDesk } from "../src/mastra/desk";

function fixture(settings: Record<string, string | undefined> = {}) {
  let now = 0;
  const limits: (number | undefined)[] = [];
  const model = new MastraLanguageModelV2Mock({
    doGenerate: async ({ maxOutputTokens }) => {
      limits.push(maxOutputTokens);
      return {
        content: [{ type: "text", text: "Done" }],
        finishReason: "stop",
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        warnings: [],
      };
    },
  });
  const agent = new Agent({
    id: "mock",
    name: "Mock",
    model,
    instructions: "Answer stock questions",
  });
  const desk = createDesk(
    agent,
    { OPENAI_API_KEY: "mock", DEMO_LIVE_CHAT: "true", ...settings },
    () => now,
  );
  function send(
    path = "/ask",
    ip = "192.0.2.1",
    code = "",
    text = "Blue widgets?",
  ) {
    const read =
      path === "/desk" ||
      path.startsWith("/api/memory") ||
      path.startsWith("/api/observability");
    return desk(
      new Request("http://localhost" + path, {
        method: read ? "GET" : "POST",
        headers: {
          "X-Demo-Access-Code": code,
          "X-Forwarded-For": crypto.randomUUID(),
          "Content-Type": "application/json",
        },
        body: read
          ? undefined
          : JSON.stringify(
              path === "/pick" ? { sku: "BW-01", quantity: 120 } : { text },
            ),
      }),
      ip,
    );
  }
  return {
    agent,
    send,
    limits,
    advance: (hours: number) => {
      now += hours * 3600000;
    },
  };
}

test("private APIs stay closed even with a valid code", async () => {
  const { send, limits } = fixture({ DEMO_ACCESS_CODE: "sample" });
  for (const path of [
    "/api/agents/warehouse/generate",
    "/api/agents/warehouse/stream",
    "/api/agents/warehouse/generate-legacy",
    "/api/chat",
    "/chat",
    "/api/memory/threads",
    "/api/observability/traces",
  ]) {
    for (const code of ["", "sample"]) {
      const res = await send(path, undefined, code);
      assert.equal(res.status, 401, path);
      assert.ok((await res.json()).error);
    }
  }
  assert.equal(limits.length, 0);
});

test("authorization and length checks precede quota use, generation is bounded", async () => {
  const { send, limits } = fixture({
    DEMO_ACCESS_CODE: "sample",
    DEMO_CHAT_DAILY_CAP: "1",
  });
  for (const code of ["", "wrong"])
    assert.equal((await send("/ask", undefined, code)).status, 401);
  assert.equal(
    (await send("/ask", undefined, "sample", "a".repeat(321))).status,
    400,
  );
  assert.equal((await send("/ask", undefined, "sample")).status, 200);
  assert.equal((await send()).status, 401);
  assert.equal((await send("/ask", undefined, "sample")).status, 429);
  assert.deepEqual(limits, [350]);
});

test("rolling IP and global caps reset independently and ignore spoofed headers", async () => {
  const { send, advance, limits } = fixture({
    DEMO_CHAT_PER_IP_PER_HOUR: "1",
    DEMO_CHAT_DAILY_CAP: "3",
  });
  const pair = await Promise.all([send(), send()]);
  assert.deepEqual(pair.map((r) => r.status).sort(), [200, 429]);
  assert.equal((await send("/ask", "192.0.2.2")).status, 200);
  advance(1);
  assert.equal((await send()).status, 200);
  assert.equal((await send("/ask", "192.0.2.3")).status, 429);
  assert.equal((await send("/pick")).status, 200);
  advance(22);
  assert.equal((await send()).status, 429);
  advance(1);
  assert.equal((await send()).status, 200);
  assert.equal(limits.length, 4);
});

test("bad caps or missing key disable chat while the public workflow still runs", async () => {
  for (const key of ["DEMO_CHAT_PER_IP_PER_HOUR", "DEMO_CHAT_DAILY_CAP"]) {
    for (const value of ["0", "", "-1", "1.5", "1x", "9007199254740992"]) {
      const { send, limits } = fixture({
        [key]: value,
        DEMO_ACCESS_CODE: "sample",
      });
      assert.equal((await send()).status, 401);
      assert.equal((await send("/ask", undefined, "sample")).status, 503);
      assert.equal(limits.length, 0);
    }
  }
  for (const settings of [
    { OPENAI_API_KEY: "" },
    { DEMO_CHAT_DAILY_CAP: "0", DEMO_ACCESS_CODE: "sample" },
  ]) {
    const { send } = fixture(settings);
    assert.equal((await send("/ask", undefined, "sample")).status, 503);
    const result = await send("/pick");
    assert.equal(result.status, 200);
    assert.deepEqual((await result.json()).plan.picks, [
      { site: "North", units: 80 },
      { site: "South", units: 40 },
    ]);
  }
});

test("a key alone never enables generation and the planner stays live", async (t) => {
  for (const flag of [undefined, "false", "TRUE", "1"]) {
    const { send, agent } = fixture({ DEMO_LIVE_CHAT: flag });
    const generate = t.mock.method(agent, "generate");
    assert.equal((await send()).status, 503);
    const result = await send("/pick");
    assert.equal(result.status, 200);
    assert.deepEqual((await result.json()).plan.picks, [
      { site: "North", units: 80 },
      { site: "South", units: 40 },
    ]);
    assert.equal(generate.mock.callCount(), 0);
  }
});

test("disabled desk shows the recorded exchange without live controls", async () => {
  for (const settings of [
    { DEMO_LIVE_CHAT: undefined },
    { OPENAI_API_KEY: undefined },
    { OPENAI_API_KEY: " " },
    { DEMO_CHAT_DAILY_CAP: "0" },
  ]) {
    const { send } = fixture(settings);
    const html = await (await send("/desk")).text();
    assert.match(
      html,
      /Recorded example, live chat is off in this public demo/,
    );
    assert.match(
      html,
      /120 blue widgets.*80 from North and 40 from South.*another 30.*five short/s,
    );
    assert.match(html, /id="planner"/);
    assert.doesNotMatch(html, /id="question"|id="code"|\/ask/);
    assert.equal((await send()).status, 503);
  }
});

test("explicit local opt-in with a key shows the live chat form", async () => {
  const { send } = fixture();
  const html = await (await send("/desk")).text();
  assert.match(html, /id="question"/);
  assert.doesNotMatch(html, /Recorded example/);
});
