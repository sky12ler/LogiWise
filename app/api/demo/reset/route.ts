import { z } from "zod";
import { db, ensureSeeded } from "@/lib/db";
import { takeAiSlot } from "@/lib/ai/rate-limit";
import { ResetConflict, resetDemoData } from "@/lib/demo-reset";

const resetSchema = z.object({ scope: z.enum(["SME", "LOGISTICS"]) });
/** One reset per workspace per minute. */
const resetLimit = { requests: 1, windowMs: 60_000 };

export async function POST(request: Request) {
  const parsed = resetSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose the SME or Logistics workspace to reset." }, { status: 400 });
  const { scope } = parsed.data;
  const wait = takeAiSlot(`reset:${scope}`, Date.now(), resetLimit);
  if (wait) return Response.json({ error: `Demo data was reset less than a minute ago. Try again in ${wait} seconds.` }, { status: 429, headers: { "Retry-After": String(wait) } });
  await ensureSeeded();
  try {
    // One transaction: if any step fails, nothing is deleted or changed.
    const report = await db.$transaction((tx) => resetDemoData(tx, scope), { maxWait: 10_000, timeout: 120_000 });
    return Response.json(report);
  } catch (problem) {
    if (problem instanceof ResetConflict) return Response.json({ error: `Nothing was changed. ${problem.message}` }, { status: 409 });
    console.error("Demo reset failed", { scope, error: problem instanceof Error ? problem.message : "unknown" });
    return Response.json({ error: "Nothing was changed. The demo reset could not complete; try again." }, { status: 500 });
  }
}
