import { Mastra } from "@mastra/core";
import { Agent } from "@mastra/core/agent";
import { registerApiRoute } from "@mastra/core/server";
import { Memory } from "@mastra/memory";
import { LibSQLStore } from "@mastra/libsql";
import {
  Observability,
  MastraStorageExporter,
  SensitiveDataFilter,
} from "@mastra/observability";
import { z } from "zod";
import { catalog, fulfil, tools, order, runPlan } from "./stock";
import { scorers } from "./scores";
import { page } from "./page";

const warehouse = new Agent({
  id: "warehouse",
  name: "Stock desk",
  model: "openai/gpt-6-luna",
  instructions: `You plan read-only warehouse picks for fictional inventory. Answer only inventory questions. Use stock to resolve product names and check stock, reservations and inbound deliveries. Always use plan for a requested quantity. For "another N" add N to the previous requested total and call plan again. Each plan replaces the previous hypothetical order. Use thread history for the product and total only. Never claim to reserve, ship or change anything. Report exact SKU, requested total, site picks and any shortage from the tool. Inbound is never available today. Ask for clarification if ambiguous. Use plain text, at most 70 words.`,
  tools,
  memory: new Memory({
    options: { lastMessages: 10, semanticRecall: false, generateTitle: false },
  }),
});
// A per-process demo budget. Also set provider-side limits before public use.
const sessions = new Map<string, { until: number; turns: number }>();
let windowEnd = 0,
  calls = 0;
const message = z.object({
  text: z.string().trim().min(1).max(320),
  thread: z.string().uuid().optional(),
});
export const mastra = new Mastra({
  agents: { warehouse },
  workflows: { fulfil },
  scorers,
  storage: new LibSQLStore({
    id: "stock-db",
    url: process.env.DATABASE_URL || "file:./stock.db",
    authToken: process.env.DATABASE_AUTH_TOKEN,
  }),
  observability: new Observability({
    configs: {
      default: {
        serviceName: "stock-desk",
        exporters: [new MastraStorageExporter()],
        spanOutputProcessors: [new SensitiveDataFilter()],
      },
    },
  }),
  server: {
    middleware: [
      async (c, next) => {
        if (!["/desk", "/pick", "/ask"].includes(c.req.path))
          return c.text("Private route", 403);
        await next();
      },
    ],
    apiRoutes: [
      registerApiRoute("/desk", {
        method: "GET",
        handler: async (c) => c.html(page),
      }),
      registerApiRoute("/pick", {
        method: "POST",
        handler: async (c) => {
          const parsed = order.safeParse(await c.req.json().catch(() => null));
          if (
            !parsed.success ||
            !catalog.some((p) => p.sku === parsed.data.sku)
          )
            return c.json(
              { error: "Select a product and enter 1 to 9999 whole units." },
              400,
            );
          const plan = await runPlan(parsed.data);
          const scores = await Promise.all(
            Object.values(scorers).map(async (s) => ({
              id: s.id,
              score: (await s.run({ input: parsed.data, output: plan })).score,
            })),
          );
          return c.json({ plan, scores });
        },
      }),
      registerApiRoute("/ask", {
        method: "POST",
        handler: async (c) => {
          const parsed = message.safeParse(
            await c.req.json().catch(() => null),
          );
          if (!parsed.success)
            return c.json({ error: "Enter a short stock question." }, 400);
          if (!process.env.OPENAI_API_KEY)
            return c.json(
              {
                error:
                  "Chat needs an OpenAI key on the server. The pick planner works offline.",
              },
              503,
            );
          const now = Date.now();
          if (now >= windowEnd) {
            windowEnd = now + 3600000;
            calls = 0;
          }
          for (const [key, s] of sessions)
            if (s.until <= now) sessions.delete(key);
          const thread = parsed.data.thread ?? crypto.randomUUID();
          const session = sessions.get(thread) ?? {
            until: now + 1800000,
            turns: 0,
          };
          if (parsed.data.thread && !sessions.has(thread))
            return c.json({ error: "Session expired. Start a new chat." }, 410);
          if (session.turns >= 10 || calls >= 40)
            return c.json(
              {
                error:
                  "Demo chat limit reached. The pick planner is still available.",
              },
              429,
            );
          calls++;
          session.turns++;
          sessions.set(thread, session);
          try {
            const result = await warehouse.generate(parsed.data.text, {
              memory: { thread, resource: thread },
              maxSteps: 4,
              modelSettings: { maxOutputTokens: 350 },
            });
            return c.json({
              thread,
              answer: result.text || "Please specify the product and quantity.",
            });
          } catch {
            return c.json(
              { error: "Chat is unavailable. Try the pick planner." },
              502,
            );
          }
        },
      }),
    ],
  },
});
