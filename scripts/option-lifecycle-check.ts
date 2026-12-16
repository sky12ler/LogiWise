// End-to-end check of the recovery-option lifecycle through the real route handlers.
// Run against a COPY of the database, never the live one:
//   cp prisma/dev.db /path/to/copy.db && DATABASE_URL="file:/path/to/copy.db" npx tsx scripts/option-lifecycle-check.ts
import { POST } from "@/app/api/incidents/route";
import { PATCH } from "@/app/api/incidents/[id]/route";
import { GET as PLAN } from "@/app/api/incidents/[id]/plan/route";
import { db } from "@/lib/db";

/* eslint-disable @typescript-eslint/no-explicit-any */
let pass = 0, fail = 0;
const check = (name: string, ok: boolean, info?: unknown) => { if (ok) pass++; else fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || info === undefined ? "" : ` :: ${JSON.stringify(info).slice(0, 500)}`}`); };
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown) => POST(new Request("http://x/api/incidents", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
const patch = async (id: string, action: string, value: unknown, approved = true) => {
  const r = await PATCH(new Request("http://x", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, value: typeof value === "string" ? value : JSON.stringify(value), approved }) }), ctx(id));
  return { status: r.status, body: await r.json() };
};
const plan = async (id: string) => { const r = await PLAN(new Request("http://x"), ctx(id)); return { status: r.status, body: await r.json() }; };
const find = (n: string) => db.incident.findFirstOrThrow({ where: { incidentNumber: n }, orderBy: { createdAt: "desc" } });

(async () => {
  await post({ source: "PLAYBOOK_DEMO" }); await post({ source: "OPS_DEMO" });
  const log = await find("LOG-01");
  let p = await plan(log.id);
  const opts = p.body.recovery;
  check("LOG-01 plan loads", p.status === 200, p.body);
  check("breakdown shows 5 options", opts.options.length === 5, opts.options.map((o: any) => o.id));
  check("LOG-01 recommends C (transfer entire load)", opts.recommendedId === "C", opts.recommendedId);
  check("no plan active before approval", p.body.lifecycle.active === null, p.body.lifecycle.active);
  const blocked = opts.options.find((o: any) => o.status !== "FEASIBLE");
  if (blocked) {
    const r = await patch(log.id, "ACCEPT_PLAN", { note: "try", optionId: blocked.id });
    check(`server refuses approving ${blocked.id} (${blocked.status})`, r.status === 409, r);
  }
  const unapproved = await patch(log.id, "ACCEPT_PLAN", { note: "x", optionId: "C" }, false);
  check("lifecycle action without human approval flag rejected", unapproved.status === 400, unapproved);
  let r = await patch(log.id, "ACCEPT_PLAN", { note: "Operator chose C", optionId: "C" });
  check("accept option C", r.status === 200, r.body);
  r = await patch(log.id, "APPROVE_PLAN", "Approved C");
  check("approval without a person responsible rejected", r.status === 400 && /person responsible/i.test(r.body.error), r.body);
  r = await patch(log.id, "APPROVE_PLAN", { note: "Approved C", owner: "Daniel Lim" });
  check("approve option C", r.status === 200, r.body);
  let stored = await db.incident.findUniqueOrThrow({ where: { id: log.id }, include: { actions: true } });
  check("condition stored as opt:C", stored.recoveryCondition === "opt:C", stored.recoveryCondition);
  check("approval did not execute any step", !stored.actions.some((a) => ["PREPARE_TRANSFER", "REASSIGN_DRIVER", "REROUTE"].includes(a.actionType)), stored.actions.map((a) => a.actionType));
  p = await plan(log.id);
  check("active plan approved and mapped to option C", p.body.lifecycle.active?.status === "APPROVED" && p.body.recovery.planOptionId === "C", { a: p.body.lifecycle.active, o: p.body.recovery.planOptionId });
  check("next step is PREPARE_TRANSFER", p.body.recovery.next?.id === "PREPARE_TRANSFER", p.body.recovery.next);
  r = await patch(log.id, "GENERATE_DRAFT", "Generate");
  const draft: string = r.body.communications?.[0]?.message ?? "";
  check("draft states approval without claiming completion", /approved a plan/i.test(draft) && !/has been (transferred|reassigned|delivered)/i.test(draft), draft);
  r = await patch(log.id, "REROUTE", "RT-07");
  check("out-of-order step refused", r.status === 409, r.body);
  r = await patch(log.id, "PREPARE_TRANSFER", "Transfer at HUB-P1.");
  check("start work: PREPARE_TRANSFER recorded", r.status === 200, r.body);
  stored = await db.incident.findUniqueOrThrow({ where: { id: log.id }, include: { actions: true } });
  const step = stored.actions.find((a) => a.actionType === "PREPARE_TRANSFER");
  check("history entry carries plan version", step?.planVersion != null, step);
  r = await patch(log.id, "RESOLVE", "done");
  check("cannot resolve before plan completes", r.status === 409, r.body);
  r = await patch(log.id, "REJECT_PLAN", { reason: "No", optionId: "A" });
  check("rejecting another option while a plan is active refused", r.status === 409, r.body);
  r = await patch(log.id, "REPLAN", "Driver changed shift");
  check("replan accepted", r.status === 200, r.body);
  p = await plan(log.id);
  check("after replan fresh approval required", !p.body.lifecycle.approved, p.body.lifecycle);
  check("plan versions preserved", p.body.lifecycle.versions.length >= 1 && p.body.lifecycle.versions.some((v: any) => v.status === "SUPERSEDED"), p.body.lifecycle.versions.map((v: any) => v.status));
  stored = await db.incident.findUniqueOrThrow({ where: { id: log.id }, include: { actions: true } });
  check("executed step preserved after replan", stored.actions.some((a) => a.actionType === "PREPARE_TRANSFER"));

  const delay = await find("ST-SAMPLE-DELAY");
  p = await plan(delay.id);
  const ids = p.body.recovery.options.map((o: any) => o.id);
  check(`delay (${p.body.recovery.rootCause.key}): road closure hides driver reassignment`, p.body.recovery.rootCause.key !== "road-closure" || !ids.includes("B"), { cause: p.body.recovery.rootCause, ids });
  const target = p.body.recovery.options[0];
  r = await patch(delay.id, "REJECT_PLAN", { reason: "", optionId: target.id });
  check("reject without reason refused", r.status === 400, r.body);
  r = await patch(delay.id, "REJECT_PLAN", { reason: "Customer declined this option", optionId: target.id });
  check("reject with reason recorded", r.status === 200, r.body);
  stored = await db.incident.findUniqueOrThrow({ where: { id: delay.id }, include: { actions: true } });
  check("incident stays open after reject", stored.status === "OPEN" || stored.status === "IN_PROGRESS", stored.status);
  check("reject reason and option in history", stored.actions.some((a) => a.actionType === "REJECT_PLAN" && /Rejected option/.test(a.details) && /Customer declined/.test(a.details)), stored.actions.map((a) => a.details));
  r = await patch(delay.id, "ESCALATE", "Held for dispatcher review");
  check("hold / escalate", r.status === 200 && r.body.status === "ESCALATED", r.body.status);

  const all = await db.incident.findMany({ select: { id: true, incidentNumber: true, category: true } });
  let bad = 0;
  for (const incident of all) {
    const q = await plan(incident.id);
    if (q.status !== 200 || !q.body.recovery?.options?.length) { bad++; console.log("  plan failed", incident.incidentNumber, incident.category, q.status, q.body.error); }
  }
  check(`all ${all.length} incidents evaluate with options`, bad === 0);
  const missing = await plan("does-not-exist");
  check("unknown incident returns 404, not 500", missing.status === 404, missing);
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
