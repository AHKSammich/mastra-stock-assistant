import { z } from "zod";
import { createStep, createWorkflow } from "@mastra/core/workflows";
import { createTool } from "@mastra/core/tools";

export const catalog = [
  {
    sku: "BW-01",
    name: "Blue widget",
    sites: [
      { site: "North", onHand: 100, reserved: 20 },
      { site: "South", onHand: 70, reserved: 5 },
    ],
    incoming: 40,
    eta: "Friday",
  },
  {
    sku: "GT-02",
    name: "Green tote",
    sites: [
      { site: "North", onHand: 16, reserved: 16 },
      { site: "South", onHand: 55, reserved: 10 },
    ],
    incoming: 0,
    eta: null,
  },
  {
    sku: "RL-03",
    name: "Red label roll",
    sites: [
      { site: "North", onHand: 0, reserved: 0 },
      { site: "South", onHand: 8, reserved: 8 },
    ],
    incoming: 60,
    eta: "Monday",
  },
];
export const item = z.object({
  sku: z.string().trim().min(1).max(40).toUpperCase(),
});
export const order = item.extend({
  quantity: z.number().int().positive().max(9999),
});
const snapshot = order.extend({
  sites: z.array(z.object({ site: z.string(), available: z.number() })),
});
export const planSchema = order.extend({
  available: z.number(),
  shortage: z.number(),
  picks: z.array(z.object({ site: z.string(), units: z.number() })),
});
export type Plan = z.infer<typeof planSchema>;
export function lookup(sku: string) {
  const row = catalog.find((p) => p.sku === sku);
  if (!row) throw new Error("Unknown SKU. Choose a product from the catalog.");
  return {
    ...row,
    sites: row.sites.map((s) => ({ ...s, available: s.onHand - s.reserved })),
  };
}
const check = createStep({
  id: "check-available",
  inputSchema: order,
  outputSchema: snapshot,
  execute: async ({ inputData }) => ({
    ...inputData,
    sites: lookup(inputData.sku).sites,
  }),
});
const allocate = createStep({
  id: "allocate-largest-first",
  inputSchema: snapshot,
  outputSchema: planSchema,
  execute: async ({ inputData: { sku, quantity, sites } }) => {
    let shortage = quantity;
    const picks: Plan["picks"] = [];
    for (const { site, available } of [...sites].sort(
      (a, b) => b.available - a.available,
    )) {
      const units = Math.min(shortage, available);
      if (units) picks.push({ site, units });
      shortage -= units;
    }
    return {
      sku,
      quantity,
      available: sites.reduce((sum, s) => sum + s.available, 0),
      picks,
      shortage,
    };
  },
});
export const fulfil = createWorkflow({
  id: "fulfil",
  inputSchema: order,
  outputSchema: planSchema,
})
  .then(check)
  .then(allocate)
  .commit();
export async function runPlan(input: z.infer<typeof order>) {
  const inputData = order.parse(input);
  lookup(inputData.sku);
  const result = await (await fulfil.createRun()).start({ inputData });
  if (result.status !== "success") throw new Error("Planning failed");
  return result.result;
}
export const tools = {
  stock: createTool({
    id: "stock",
    description:
      "List all SKUs, on-hand, reserved, available and inbound units by product. Use to resolve names.",
    inputSchema: z.object({}),
    execute: async () => catalog.map((p) => lookup(p.sku)),
  }),
  plan: createTool({
    id: "plan",
    description:
      "Check fulfilment now for the entire requested quantity. Read-only.",
    inputSchema: order,
    execute: async (input) => runPlan(input),
  }),
};
