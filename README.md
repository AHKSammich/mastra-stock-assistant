# Stock Desk

Can we ship 120 blue widgets today? North has 100 on hand but 20 are reserved. Pick 80 from North and 40 from South. Ask for another 30 and the revised order is **five short**, even with 40 more due Friday.

**The public demo has no API key and never calls a model.** Try the live pick planner alongside a recorded example conversation. Change the quantity from 120 to 150 to reproduce the shortage.

![Local Stock Desk with live chat enabled showing a split pick](docs/stock-desk.png)

A read-only warehouse assistant built with Mastra and fictional inventory. Plans never reserve or ship goods.

## Run locally

Clone the repository and use Node 24 and pnpm 12. Set `MASTRA_HOST=127.0.0.1` for a loopback-only preview. The planner works offline. Live chat is off by default.

To try live chat locally, create `.env` from `.env.example`, supply your own `OPENAI_API_KEY` and set `DEMO_LIVE_CHAT=true`. Restart the server after changes. Both settings are required. The agent uses `openai/gpt-6-luna` and requests can incur charges on your account.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Open [Stock Desk](http://localhost:4111/desk). If the CLI prints another port, use that port with /desk.

## Local chat access and limits

Anyone can open `GET /desk` and run the deterministic workflow through `POST /pick` without credentials or a model. With chat off, `POST /ask` returns 503. With chat enabled, only that endpoint can use the model and it is rate-limited. The server blocks direct access to Mastra agent generation, streaming, memory and trace APIs even with a valid code.

Set these values on the server and restart after changes. Keep secrets out of source control.

| Variable | Default | Effect |
| --- | --- | --- |
| `OPENAI_API_KEY` | Unset | Your own key for local chat. |
| `DEMO_LIVE_CHAT` | Off | Only the exact value `true` enables live chat with a key. |
| `DEMO_ACCESS_CODE` | Unset | Set a long random code to restrict chat. Enter it in the page or send the `X-Demo-Access-Code` header over HTTPS. Empty skips the code check for enabled chat. |
| `DEMO_CHAT_PER_IP_PER_HOUR` | 20 | Chat attempts per connecting IP over the last hour. |
| `DEMO_CHAT_DAILY_CAP` | 200 | Chat attempts across all clients over the last 24 hours. |

Use positive decimal integers without leading zeros. Zero, blank or invalid caps disable chat. A missing or wrong required code returns 401, an exhausted limit returns 429 and disabled chat returns 503. The planner remains available in all three cases.

Each session allows 10 turns. Each question allows 320 characters and up to four model steps with 350 output tokens per step. A failed generation still consumes a turn and quota. These limits count chat requests, not provider calls or dollars.

## Try it with local chat enabled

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

## Before public hosting

Use the production build with HTTPS. Omit `OPENAI_API_KEY` entirely and leave `DEMO_LIVE_CHAT` unset. Verify that the page shows the recording and that `POST /ask` returns 503.

Quotas and sessions live in one process and reset on restart. Use shared, persistent counters and session storage before scaling to multiple replicas or relying on quotas across restarts. The server uses the socket address and ignores forwarded IP headers. Clients behind one reverse proxy share its hourly quota.

For durable storage configure a hosted LibSQL `DATABASE_URL` and `DATABASE_AUTH_TOKEN`. Keep the database and traces private and set a retention policy before accepting user data.
