import { Mastra } from "@mastra/core";
import { Agent } from "@mastra/core/agent";

import { Memory } from "@mastra/memory";
import { LibSQLStore } from "@mastra/libsql";
import {
  Observability,
  MastraStorageExporter,
  SensitiveDataFilter,
} from "@mastra/observability";

import { fulfil, tools } from "./stock";
import { scorers } from "./scores";
import { createDesk } from "./desk";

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
const desk = createDesk(warehouse, process.env);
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
      async (c) => {
        // Trust only the Node socket. Proxied clients share their proxy's allowance.
        return desk(c.req.raw, c.env?.incoming?.socket?.remoteAddress);
      },
    ],
  },
});
