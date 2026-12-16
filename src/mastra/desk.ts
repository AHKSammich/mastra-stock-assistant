import { createHash, timingSafeEqual } from "node:crypto";
import type { Agent } from "@mastra/core/agent";
import { z } from "zod";
import { catalog, order, runPlan } from "./stock";
import { scorers } from "./scores";
import { page } from "./page";

const digest = (value: string) => createHash("sha256").update(value).digest();
function cap(value: string | undefined, fallback: number) {
  if (value === undefined) return fallback;
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value))
    ? Number(value)
    : 0;
}
function error(status: number, message: string) {
  return Response.json({ error: message }, { status });
}
const message = z.object({
  text: z.string().max(320).trim().min(1),
  thread: z.string().uuid().optional(),
});

async function pick(req: Request) {
  const parsed = order.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !catalog.some((p) => p.sku === parsed.data.sku))
    return Response.json(
      { error: "Select a product and enter 1 to 9999 whole units." },
      { status: 400 },
    );
  const plan = await runPlan(parsed.data);
  const scores = await Promise.all(
    Object.values(scorers).map(async (s) => ({
      id: s.id,
      score: (await s.run({ input: parsed.data, output: plan })).score,
    })),
  );
  return Response.json({ plan, scores });
}

// Terminal middleware: never forward arbitrary requests to Mastra's APIs.
export function createDesk(
  agent: Agent,
  env: Record<string, string | undefined>,
  clock = Date.now,
) {
  const code = env.DEMO_ACCESS_CODE ? digest(env.DEMO_ACCESS_CODE) : undefined;
  const hourly = cap(env.DEMO_CHAT_PER_IP_PER_HOUR, 20);
  const daily = cap(env.DEMO_CHAT_DAILY_CAP, 200);
  const live =
    env.DEMO_LIVE_CHAT === "true" && Boolean(env.OPENAI_API_KEY?.trim());
  const html = page(live && hourly > 0 && daily > 0);
  const byIp = new Map<string, number[]>();
  const day: number[] = [];
  const sessions = new Map<string, { until: number; turns: number }>();
  return async (req: Request, ip = "unknown") => {
    const path = new URL(req.url).pathname;
    if (path === "/desk" && req.method === "GET")
      return new Response(html, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    if (path === "/pick" && req.method === "POST") return pick(req);
    if (path !== "/ask" || req.method !== "POST")
      return error(401, "Private API. Use Stock Desk.");
    if (
      live &&
      code &&
      !timingSafeEqual(
        code,
        digest(req.headers.get("X-Demo-Access-Code") ?? ""),
      )
    )
      return error(401, "Enter a valid demo access code.");
    if (!live || !hourly || !daily)
      return error(503, "Chat is disabled. The pick planner is available.");
    const parsed = message.safeParse(await req.json().catch(() => null));
    if (!parsed.success)
      return Response.json(
        { error: "Enter a short stock question." },
        { status: 400 },
      );

    const now = clock();
    while (day.length && day[0] <= now - 86400000) day.shift();
    for (const [address, times] of byIp) {
      while (times.length && times[0] <= now - 3600000) times.shift();
      if (!times.length) byIp.delete(address);
    }
    const hour = byIp.get(ip) ?? [];
    if (day.length >= daily)
      return error(429, "Daily chat limit reached. Try the pick planner.");
    if (hour.length >= hourly)
      return error(429, "Hourly chat limit reached. Try the pick planner.");
    for (const [key, s] of sessions) if (s.until <= now) sessions.delete(key);
    const thread = parsed.data.thread ?? crypto.randomUUID();
    const session = sessions.get(thread) ?? {
      until: now + 1800000,
      turns: 0,
    };
    if (parsed.data.thread && !sessions.has(thread))
      return Response.json(
        { error: "Session expired. Start a new chat." },
        { status: 410 },
      );
    if (session.turns >= 10)
      return Response.json(
        {
          error:
            "Demo chat limit reached. The pick planner is still available.",
        },
        { status: 429 },
      );
    // Reserve before awaiting generation. Failed calls count.
    hour.push(now);
    byIp.set(ip, hour);
    day.push(now);
    session.turns++;
    sessions.set(thread, session);
    try {
      const result = await agent.generate(parsed.data.text, {
        memory: { thread, resource: thread },
        maxSteps: 4,
        modelSettings: { maxOutputTokens: 350 },
      });
      return Response.json({
        thread,
        answer: result.text || "Please specify the product and quantity.",
      });
    } catch {
      return Response.json(
        { error: "Chat is unavailable. Try the pick planner." },
        { status: 502 },
      );
    }
  };
}
