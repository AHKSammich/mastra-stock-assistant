import { createScorer } from "@mastra/core/evals";
import { lookup, order, planSchema } from "./stock";
export const balance = createScorer({
  id: "order-balance",
  description: "Do picked and short units reconcile with the original request?",
}).generateScore(({ run }) => {
  const input = order.parse(run.input),
    p = planSchema.parse(run.output);
  return Number(
    p.sku === input.sku &&
      p.quantity === input.quantity &&
      Number.isInteger(p.shortage) &&
      p.shortage >= 0 &&
      p.picks.reduce((n, x) => n + x.units, p.shortage) === input.quantity,
  );
});
export const capacity = createScorer({
  id: "reservation-safety",
  description:
    "Respect each warehouse limit and use free stock before reporting a shortage.",
}).generateScore(({ run }) => {
  const p = planSchema.parse(run.output),
    input = order.parse(run.input);
  const { sites } = lookup(input.sku);
  const free = sites.reduce((n, x) => n + x.available, 0);
  return Number(
    p.available === free &&
      p.shortage === Math.max(0, input.quantity - free) &&
      p.picks.every(
        (x) =>
          Number.isInteger(x.units) &&
          x.units > 0 &&
          sites.some((s) => s.site === x.site),
      ) &&
      sites.every(
        (s) =>
          p.picks
            .filter((x) => x.site === s.site)
            .reduce((n, x) => n + x.units, 0) <= s.available,
      ),
  );
});
export const scorers = { balance, capacity };
