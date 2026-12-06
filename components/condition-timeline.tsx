"use client";

import { useState } from "react";
import { conditionTimeline, timelineStages, type SellerChoice, type TimelineInput } from "@/lib/sme-conditions";
import type { QueueRow } from "@/lib/seller-queue";
import { Badge, Button } from "./ui";

const choiceLabel: Record<SellerChoice, string> = { ACCEPT: "Accepted", REJECT: "Rejected", REPLAN: "Replanning", HOLD: "On hold" };

export function ConditionTimeline({ row, input, busy, canHold, decide, accept }: {
  row: QueueRow; input: Omit<TimelineInput, "condition">; busy: boolean; canHold: boolean;
  decide: (choice: SellerChoice, reason?: string) => Promise<unknown>; accept: () => Promise<unknown>;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  if (!row.condition) {
    return <section aria-label="Action timeline" className="my-4 flex flex-wrap items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
      <Badge tone="green">{row.resolution}</Badge><b>{row.issue}</b><span className="text-slate-700">No open condition. LogiWise keeps monitoring the shipment.</span>
    </section>;
  }
  const timeline = conditionTimeline({ condition: row.condition, ...input });
  const { spec, choice, reached, seller } = timeline;
  const deciding = !choice || choice !== "ACCEPT";
  const stageState = (index: number) => index < reached ? "done" : index === reached ? "current" : "todo";
  return <section id="action-timeline" tabIndex={-1} aria-labelledby="timeline-title" className="decision-anchor my-4 space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><p className="text-xs font-black uppercase tracking-wider text-slate-500">Condition {spec.id} · {spec.category}</p>
        <h4 id="timeline-title" className="text-lg font-black">{spec.title}</h4></div>
      <Badge tone={row.resolution === "Needs Attention" || row.resolution === "Escalated" ? "red" : row.resolution === "Resolved" ? "green" : "orange"}>{row.resolution}</Badge>
    </div>
    <ol className="grid gap-1 sm:grid-cols-6" aria-label="Action timeline">
      {timelineStages.map((stage, index) => {
        const state = stageState(index);
        const blocked = index === 2 && choice && choice !== "ACCEPT";
        const label = index === 2 && choice ? `${stage}: ${choiceLabel[choice]}` : index === 5 && timeline.escalated ? "Escalated" : stage;
        return <li key={stage} aria-current={state === "current" ? "step" : undefined}
          className={`rounded-lg px-2 py-1.5 text-xs font-bold ${blocked ? "bg-red-50 text-red-800" : state === "done" ? "bg-emerald-50 text-emerald-800" : state === "current" ? "bg-brand-50 text-brand-600 ring-1 ring-brand-500" : "bg-slate-50 text-slate-500"}`}>
          {state === "done" && !blocked ? "✓ " : `${index + 1}. `}{label}
        </li>;
      })}
    </ol>
    <dl className="grid gap-3 text-sm sm:grid-cols-3">
      <div><dt className="font-bold">Recommended action</dt><dd className="text-slate-700">{spec.action}</dd></div>
      <div><dt className="font-bold">Verify before acting</dt><dd className="text-slate-700">{spec.verify}</dd></div>
      <div><dt className="font-bold">Completes when</dt><dd className="text-slate-700">{spec.completes}</dd></div>
    </dl>
    {seller && <p className={`rounded-lg p-2 text-sm ${seller.choice === "ACCEPT" ? "bg-emerald-50" : "bg-red-50 text-red-900"}`}>
      Seller decision: <b>{choiceLabel[seller.choice]}</b>{seller.reason && ` — ${seller.reason}`}. {seller.choice === "ACCEPT" ? spec.onAccept : spec.onReject}{seller.choice !== "ACCEPT" && ". The order stays in Needs Attention until the condition is resolved."}
    </p>}
    {deciding ? <div className="space-y-2 border-t pt-3">
      <p className="text-sm"><b>Accept</b> — {spec.onAccept}. <b>Reject</b> — {spec.onReject}.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={async () => { await decide("ACCEPT"); await accept(); }}>Accept: {row.next}</Button>
        <Button variant="secondary" disabled={busy} onClick={() => setRejecting(!rejecting)}>Reject</Button>
        <Button variant="secondary" disabled={busy} onClick={() => decide("REPLAN")}>Replan</Button>
        {canHold && choice !== "HOLD" && <Button variant="ghost" disabled={busy} onClick={() => decide("HOLD")}>Hold</Button>}
      </div>
      {rejecting && <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-64 flex-1"><span className="label">Reason for rejecting the recommendation</span>
          <input className="field" value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} /></label>
        <Button variant="danger" disabled={busy || !reason.trim()} onClick={async () => { await decide("REJECT", reason); setReason(""); setRejecting(false); }}>Record rejection</Button>
      </div>}
    </div> : !timeline.waiting && !timeline.submitted && <div className="border-t pt-3"><Button disabled={busy} onClick={accept}>{row.next}</Button></div>}
  </section>;
}
