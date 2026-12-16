import { test } from "node:test";
import assert from "node:assert/strict";
import { runPlan } from "../src/mastra/stock";
import { balance, capacity } from "../src/mastra/scores";
test("split pick, repeat without mutation, then add 30", async () => {
  const input = { sku: "BW-01", quantity: 120 };
  const p = await runPlan(input);
  assert.deepEqual(p.picks, [
    { site: "North", units: 80 },
    { site: "South", units: 40 },
  ]);
  assert.deepEqual(await runPlan(input), p);
  assert.equal((await runPlan({ ...input, quantity: 150 })).shortage, 5);
  assert.equal(
    (await balance.run({ input, output: { ...p, shortage: 1 } })).score,
    0,
  );
  assert.equal(
    (
      await capacity.run({
        input,
        output: {
          ...p,
          picks: [
            { site: "North", units: 70 },
            { site: "North", units: 50 },
          ],
        },
      })
    ).score,
    0,
  );
});
test("inbound and fully reserved units cannot be picked", async () => {
  assert.equal((await runPlan({ sku: "RL-03", quantity: 2 })).shortage, 2);
  assert.deepEqual((await runPlan({ sku: "gt-02", quantity: 45 })).picks, [
    { site: "South", units: 45 },
  ]);
});
test("unknown and invalid requests", async () => {
  for (const quantity of [0, -1, 1.2, 10000])
    await assert.rejects(runPlan({ sku: "BW-01", quantity }));
  await assert.rejects(runPlan({ sku: "UNKNOWN", quantity: 5 }), /Unknown SKU/);
});
