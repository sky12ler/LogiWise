"use client";

import { moneyMYR } from "@/lib/order-business";
import type { CourierSuitability } from "@/lib/analysis-output";
import type { QuotationAnalysis } from "@/lib/quotation-analysis";
import { quotationSummary } from "@/lib/quotation-analysis";
import type { ReactNode } from "react";
import { Badge, Button } from "./ui";

export const verificationLabels = { VERIFIED: "Ready for Review", NEEDS_CLARIFICATION: "Needs Clarification", REQUIRES_REVIEW: "Requires Review" } as const;

type Row = { code: string; courier: string; service?: string; cost: number; minDays: number; days: number; suitability: CourierSuitability; risks: string[]; details: ReactNode; action?: ReactNode;
  order?: { contribution: ReactNode; label?: string };
};

export function EvidenceFields({ fields }: { fields: [string, ReactNode][] }) {
  return <dl className="grid gap-3 text-sm sm:grid-cols-2">{fields.map(([name, value]) =>
    <div key={name} className="min-w-0 break-words"><dt className="font-bold">{name}</dt><dd>{value ?? "Not supplied"}</dd></div>)}</dl>;
}

export function CourierComparison({ rows, mode }: { rows: Row[]; mode?: "order" | "history" }) {
  const columns = ["Courier / Service", "Total price", "Estimated delivery", "Suitability", ...(mode ? ["Estimated contribution"] : []), "Major risks"];
  const title = mode === "history" ? "Saved comparison quotations" : "Courier Comparison & Risks";
  return <section className="comparison-section min-w-0 space-y-2 rounded-xl border border-slate-200 bg-surface p-3" aria-label={title}>
    <h4 data-tour={mode === "order" ? "seller-comparison" : undefined} className="font-black">{title}</h4>
    {mode === "history" && <p className="text-sm text-slate-600">Prices, suitability and risks as recorded at the time of comparison.</p>}
    {rows.length ? <table role="table" className="adaptive-comparison w-full text-left text-sm">
      <thead role="rowgroup"><tr role="row">{columns.map((heading) => <th key={heading} scope="col" role="columnheader" className="px-2 py-2">{heading}</th>)}</tr></thead>
      <tbody role="rowgroup">{rows.map((row) => {
        const risks = mode ? row.risks : row.risks.slice(0, 1);
        const evidence = <>{risks.length > 1 ? <ul className="list-disc space-y-1 pl-4">{risks.map((risk) => <li key={risk}>{risk}</li>)}</ul>
          : <p>{risks[0] || "No mandatory conflict found."}</p>}<details className="mt-1">
          <summary className="cursor-pointer font-bold text-brand-600">Quote evidence</summary>
          {!mode && row.risks.length > 1 && <ul className="list-disc space-y-1 py-2 pl-4">{row.risks.slice(1).map((risk) => <li key={risk}>{risk}</li>)}</ul>}
          <div className="mt-2">{row.details}</div>
        </details>{row.action && <div className="mt-2">{row.action}</div>}</>;
        const suitability = <Badge tone={row.suitability === "VERIFIED" ? "green" : row.suitability === "UNCERTAIN" ? "orange" : "red"}>{row.suitability === "VERIFIED" ? "Verified eligible" : row.suitability === "UNCERTAIN" ? "Needs verification" : "Excluded"}</Badge>;
        const delivery = row.minDays === row.days ? `${row.days} ${row.days === 1 ? "day" : "days"}` : `${row.minDays}–${row.days} days`;
        const cells: ReactNode[] = [moneyMYR(row.cost), delivery, suitability];
        if (mode) cells.push(row.order?.contribution ?? "Unverified");
        cells.push(evidence);
        return <tr role="row" key={row.code} className="align-top border-t border-slate-200">
          <th scope="row" role="rowheader" className="px-2 py-2">
            <span>{row.courier}</span>{row.service && <span className="block font-normal">{row.service}</span>}
            {row.order?.label && <span className="mt-1 block text-sm font-semibold text-orange-900">{row.order.label}</span>}
          </th>
          {cells.map((value, index) => <td role="cell" key={columns[index + 1]} className="px-2 py-2">
            <span className="comparison-label" aria-hidden="true">{columns[index + 1]}</span><div className="min-w-0 break-words">{value}</div>
          </td>)}
        </tr>;
      })}</tbody>
    </table> : <p className="text-sm text-slate-600">No structured courier rows are available.</p>}
  </section>;
}

export function QuotationOutput({ analysis, busy, clarify }: { analysis: QuotationAnalysis; busy: boolean; clarify: (fields: FormData) => void }) {
  const { shipment } = analysis;
  return <div className="space-y-3">
    <section className="rounded-xl border border-orange-200 bg-orange-50 p-4">
      <h4 className="font-black">Best Shipping Decision / Courier Recommendation</h4>
      <p className="mt-2 text-sm">{quotationSummary(analysis)}</p>
      {analysis.best?.risks.length ? <p className="mt-2 text-sm font-semibold">Watch out: {analysis.best.risks.join(" ")}</p> : null}
    </section>
    <section className="rounded-xl border border-blue-100 bg-blue-50 p-4">
      <div className="mb-3 flex flex-wrap justify-between gap-2"><h4 className="font-black">Shipment Details &amp; Validation</h4><Badge tone={analysis.verification === "VERIFIED" ? "green" : "orange"}>{verificationLabels[analysis.verification]}</Badge></div>
      <EvidenceFields fields={[
        ["Reference", shipment.reference], ["Origin", shipment.origin], ["Destination", shipment.destination],
        ["Weight", shipment.weightKg === null ? null : `${shipment.weightKg} kg`], ["Dimensions", shipment.dimensionsCm ? `${shipment.dimensionsCm.join(" × ")} cm` : null],
        ["Parcel type", shipment.parcelType], ["Budget", moneyMYR(shipment.budget)],
        ["Delivery deadline", shipment.deadlineDays ? `${shipment.deadlineDays} days from pickup` : null], ["Service preference", shipment.preference],
        ["Source", analysis.source], ["Document date", analysis.sourceTimestamp],
      ]} />
      {analysis.synthetic && <p className="mt-2 text-sm font-semibold">Synthetic quotation evidence</p>}
      {analysis.missing.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-orange-900">{analysis.missing.map((entry) => <li key={entry}>{entry}</li>)}</ul>}
      {!analysis.missing.length && <details className="mt-3"><summary className="cursor-pointer font-bold">Amend verified quotation inputs</summary>
        <QuotationClarification shipment={shipment} busy={busy} clarify={clarify} />
      </details>}
      {analysis.missing.length > 0 && <section className="mt-3 text-sm"><h5 className="font-bold">Clarify shipment requirements</h5>
        <QuotationClarification shipment={shipment} busy={busy} clarify={clarify} />
      </section>}
    </section>
    <CourierComparison rows={analysis.options.map((row) => ({ ...row, details: <EvidenceFields fields={[
      ["Base price", moneyMYR(row.baseCost)], ["Additional fees", moneyMYR(row.additionalFees)],
      ["Calculated total", moneyMYR(row.baseCost + row.additionalFees)], ["Restrictions", row.restrictions], ["Valid until", row.validUntil],
    ]} /> }))} />
  </div>;
}

function QuotationClarification({ shipment, busy, clarify }: { shipment: QuotationAnalysis["shipment"]; busy: boolean; clarify: (fields: FormData) => void }) {
  return (
        <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); clarify(new FormData(event.currentTarget)); }}>
          <label><span className="label">Budget (MYR)</span><input className="field" name="budget" inputMode="decimal" defaultValue={shipment.budget === null ? "" : (shipment.budget / 100).toFixed(2)} /></label>
          <label><span className="label">Delivery timeframe (days)</span><input className="field" name="deadlineDays" type="number" min={1} max={90} defaultValue={shipment.deadlineDays ?? ""} /></label>
          <Button disabled={busy} type="submit" variant="secondary">Save clarification and recheck</Button>
        </form>
  );
}
