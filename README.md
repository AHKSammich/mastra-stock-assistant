# Stock Desk

Can we ship 120 blue widgets today? North has 100 on hand but 20 are reserved. Pick 80 from North and 40 from South. Ask for another 30 and the revised order is **five short**, even with 40 more due Friday.

![Stock Desk showing a split pick](docs/stock-desk.png)

A read-only warehouse assistant built with Mastra and fictional inventory. Plans never reserve or ship goods.

## Run locally

Use Node 24 and pnpm 12. Set MASTRA_HOST to 127.0.0.1 for a loopback-only preview. The planner works offline. To enable chat, create .env using .env.example, set OPENAI_API_KEY locally and restart the server. The agent uses openai/gpt-6-luna.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Open [Stock Desk](http://localhost:4111/desk). If the CLI prints another port, use that port with /desk.

## Try it

- Ask "Can we ship 120 blue widgets?" then "What if we need another 30?" in the same chat. Expect 145 available against 150 requested.
- Ask "When do more red label rolls arrive?" All eight on hand are reserved. The 60 due Monday cannot ship today.
- Plan 45 green totes. South alone covers the order. Try 46 for a shortage of one.

The planner and chat are independent. The agent uses the last ten messages from the current thread. New chat starts a fresh thread. Active sessions expire after 30 minutes or a server restart. Stored messages and traces can outlive a session. Use sample data only.

## Design

```mermaid
flowchart LR
  Chat --> Agent[Mastra agent]
  Agent <--> Memory[Thread memory]
  Agent --> Stock[Stock lookup]
  Agent --> Plan[Plan tool]
  Plan --> Check[Subtract reservations]
  Planner --> Check
  Check --> Allocate[Pick largest free balance first]
  Allocate --> Result[Picks and shortage]
  Result --> Evals[Planner scores]
  Agent -.-> Traces[Mastra tracing]
  Check -.-> Traces
  Allocate -.-> Traces
```

The model interprets questions. The two-step workflow calculates picks in whole units, excluding inbound deliveries. Both tools and the planner share one catalog. Use the planner to cross-check model answers.

## Verification

```sh
pnpm lint
pnpm check
pnpm test
pnpm eval
pnpm traces
```

The mock-model test exercises real tool calls, memory and thread isolation without an API key. Two Mastra scorers evaluate workflow results across four cases. Order balance checks that picks and shortage add up to the request. Reservation safety checks cumulative site limits, free stock and avoidable shortages. Tests include deliberately incorrect plans. The scores do not grade model prose.

After opening the planner, allow a few seconds for trace export. The traces command reads recent span names and IDs from local stock.db. A sensitive-data filter runs before export. The custom interface restricts access to standard agent, memory and trace APIs.

## Mastra Platform Server

Authenticate with the Mastra CLI. Prepare a dedicated .env.production containing only intended deployment settings such as MASTRA_HOST=0.0.0.0. The CLI uploads the selected file. Keep local credentials separate. When ready to publish, run `pnpm exec mastra deploy --env-file .env.production` and append /desk to the server URL. Configure secrets in the platform dashboard.

For durable storage set a hosted LibSQL DATABASE_URL and DATABASE_AUTH_TOKEN. Local platform disk is ephemeral. The demo assumes one process for chat sessions and limits chat to 10 requests per session and 40 per hour per process. Configure provider spending controls before public use. Multiple replicas would require shared session and rate-limit storage.
