import { runPlan } from "../src/mastra/stock";
import { scorers } from "../src/mastra/scores";
for (const input of [
  { sku: "BW-01", quantity: 120 },
  { sku: "BW-01", quantity: 150 },
  { sku: "RL-03", quantity: 1 },
  { sku: "GT-02", quantity: 45 },
]) {
  const output = await runPlan(input);
  for (const scorer of Object.values(scorers)) {
    const { score } = await scorer.run({ input, output });
    console.log(input.sku, input.quantity, scorer.id, score);
    if (score !== 1) process.exitCode = 1;
  }
}
