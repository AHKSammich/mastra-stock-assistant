import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
if (!existsSync("stock.db")) {
  console.log("Open /desk on the local server first.");
} else {
  const db = new DatabaseSync("stock.db", {readOnly:true});
  console.table(db.prepare("SELECT traceId, name FROM mastra_ai_spans ORDER BY rowid DESC LIMIT 15").all());
  db.close();
}
