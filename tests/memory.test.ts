import { test } from "node:test";
import assert from "node:assert/strict";
import { Agent } from "@mastra/core/agent";
import { MastraLanguageModelV2Mock } from "@mastra/core/test-utils/llm-mock";
import { Memory } from "@mastra/memory";
import { LibSQLStore } from "@mastra/libsql";
import { tools } from "../src/mastra/stock";

test("agent receives tool output and keeps earlier orders within one thread", async () => {
  const prompts: string[] = [];
  const model = new MastraLanguageModelV2Mock({
    doGenerate: async ({ prompt }) => {
      prompts.push(JSON.stringify(prompt));
      const first = prompts.length === 1;
      return {
        content: first
          ? [
              {
                type: "tool-call",
                toolName: "plan",
                toolCallId: "pick1",
                input: JSON.stringify({ sku: "BW-01", quantity: 120 }),
              },
            ]
          : [{ type: "text", text: "Done" }],
        finishReason: first ? "tool-calls" : "stop",
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        warnings: [],
      };
    },
  });
  const agent = new Agent({
    id: "test",
    name: "Test",
    instructions: "Plan picks",
    tools,
    model,
    memory: new Memory({
      storage: new LibSQLStore({ id: "test", url: ":memory:" }),
      options: {
        lastMessages: 10,
        semanticRecall: false,
        generateTitle: false,
      },
    }),
  });
  const memory = { thread: "one", resource: "reviewer" };
  await agent.generate("Ship 120 blue widgets", { memory });
  assert.match(prompts[1], /North/);
  await agent.generate("Another 30?", { memory });
  assert.match(prompts.at(-1)!, /Ship 120 blue widgets/);
  await agent.generate("What was the order?", {
    memory: { ...memory, thread: "two" },
  });
  assert.doesNotMatch(prompts.at(-1)!, /Ship 120 blue widgets/);
});
