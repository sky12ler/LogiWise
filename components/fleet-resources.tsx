"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ChevronRight, CircleAlert, XCircle } from "lucide-react";
import type { fleetContext } from "@/lib/demo-fleet";
import { categoryDefinition } from "@/lib/incident-taxonomy";
import { formatDate } from "@/lib/utils";
import { Badge, Button, Empty } from "./ui";

type Fleet = Awaited<ReturnType<typeof fleetContext>>;
type Verdict = "yes" | "check" | "no";
type CaseOption = { id: string; incidentNumber: string; category: string; analysis: { priority: string } };

/** Categories whose recovery depends on drivers, vehicles or routes. */
const fleetCategories = new Set(["breakdown", "capacity", "driver", "delay", "route"]);
const words = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/^./, (char) => char.toUpperCase());

function duration(minutes: number) {
  const hours = Math.floor(Math.abs(minutes) / 60);
  const rest = Math.round(Math.abs(minutes) % 60);
  return hours ? `${hours} h ${String(rest).padStart(2, "0")} m` : `${rest} m`;
}

/** Eligible → can; ineligible with documented reasons → cannot; ineligible without reasons → needs a person to check. */
const verdictOf = (eligible: boolean, reasons: string[]): Verdict => eligible ? "yes" : reasons.length ? "no" : "check";
const verdictRank: Record<Verdict, number> = { yes: 0, check: 1, no: 2 };

function VerdictTag({ verdict, yes, no }: { verdict: Verdict; yes: string; no: string }) {
  const Icon = verdict === "yes" ? CheckCircle2 : verdict === "no" ? XCircle : CircleAlert;
  return <Badge tone={verdict === "yes" ? "green" : verdict === "no" ? "red" : "orange"}>
    <Icon aria-hidden="true" className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />{verdict === "yes" ? yes : verdict === "no" ? no : "Needs check"}
  </Badge>;
}

function Reasons({ items }: { items: string[] }) {
  return items.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-slate-600">{items.map((item) => <li key={item}>{item}</li>)}</ul>;
}

/** Free capacity of the vehicle, with a marker at the load that has to move. */
function CapacityBar({ free, capacity, load }: { free: number; capacity: number; load: number }) {
  const pct = (value: number) => `${Math.max(0, Math.min(100, (value / Math.max(capacity, 1)) * 100))}%`;
  const fits = load > 0 && free >= load;
  return <div className="space-y-1">
    <div className="relative h-2.5 rounded-full bg-slate-200" role="img" aria-label={`${free} of ${capacity} kg free${load ? `; load is ${load} kg` : ""}`}>
      <div className={`h-2.5 rounded-full ${fits ? "bg-emerald-600" : "bg-slate-400"}`} style={{ width: pct(free) }} />
      {load > 0 && load <= capacity && <div className="absolute -top-1 h-[18px] w-0.5 bg-navy-950" style={{ left: pct(load) }} title={`Load: ${load} kg`} />}
    </div>
    <p className="text-xs text-slate-600"><b className="text-navy-950">{free} of {capacity} kg free</b>{load > 0 && ` · load needs ${load} kg`}</p>
  </div>;
}

function Summary({ title, value, hint }: { title: string; value: string; hint?: string }) {
  return <div className="card min-w-0 p-3 sm:p-4"><p className="text-sm font-semibold text-slate-600">{title}</p><p className="text-2xl font-black tabular-nums">{value}</p>{hint && <p className="text-xs text-slate-500">{hint}</p>}</div>;
}

export function FleetResources({ incidents, caseId, chooseCase, openCase }: {
  incidents: CaseOption[]; caseId: string; chooseCase: (id: string) => void; openCase: (id: string) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; fleet?: Fleet; error?: string }>();
  const key = `${caseId}:${attempt}`;
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(caseId ? `/api/fleet?case=${encodeURIComponent(caseId)}` : "/api/fleet", { signal: controller.signal });
        if (!response.ok) throw new Error("The fleet source is unavailable. Retry or choose another case.");
        const fleet: Fleet = await response.json();
        if (!controller.signal.aborted) setResult({ key, fleet });
      } catch (problem) {
        if (!controller.signal.aborted) setResult({ key, error: problem instanceof Error ? problem.message : "Fleet data could not be loaded." });
      }
    }
    void load();
    return () => controller.abort();
  }, [caseId, key]);
  const current = result?.key === key ? result : undefined;
  const fleet = current?.fleet;
  const choices = incidents.filter((incident) => incident.id === caseId || fleetCategories.has(categoryDefinition(incident.category)?.key ?? ""));

  const loadKg = fleet?.requiredKg ?? 0;
  const drivers = [...(fleet?.drivers ?? [])].map((driver) => ({ ...driver, verdict: verdictOf(driver.eligible, driver.exclusions) }))
    .sort((a, b) => verdictRank[a.verdict] - verdictRank[b.verdict]);
  const routes = [...(fleet?.candidates ?? [])].map((route) => ({ ...route, verdict: verdictOf(route.eligible, route.exclusions) }))
    .sort((a, b) => verdictRank[a.verdict] - verdictRank[b.verdict]);
  const baseline = fleet?.originalRoutes.find(({ details }) => details)?.details;
  const evidence = fleet?.telemetry;

  return <div className="space-y-4">
    <section className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-black">Can we recover this load?</h3><Badge tone="orange">Synthetic operational data</Badge></div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 sm:max-w-md"><span className="label">Check resources for</span><select className="field" value={caseId} onChange={(event) => chooseCase(event.target.value)}>
          <option value="">Demo breakdown load (no case)</option>
          {choices.map((incident) => <option key={incident.id} value={incident.id}>{incident.incidentNumber} · {incident.category} · {words(incident.analysis.priority)}</option>)}
        </select></label>
        {caseId && <Button variant="secondary" onClick={() => openCase(caseId)}>Open case <ChevronRight aria-hidden="true" className="h-4 w-4" /></Button>}
      </div>
      {fleet && <p className="text-sm">
        <b>Load to move:</b> {fleet.shipments.length ? `${fleet.shipments.length} parcel${fleet.shipments.length === 1 ? "" : "s"} · ${loadKg} kg` : "not documented for this case"}
        {evidence && <> · from {evidence.name}, {evidence.transferBay} · <span className={evidence.fresh ? "" : "font-semibold text-red-700"}>{evidence.fresh ? "fresh" : "stale"} evidence, {formatDate(evidence.observedAt)}</span></>}
      </p>}
    </section>

    {!current && <p role="status">Retrieving fleet evidence…</p>}
    {current?.error && <div role="alert" className="decision-warning">{current.error} <Button variant="secondary" onClick={() => setAttempt((value) => value + 1)}>Retry</Button></div>}

    {fleet && <>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Resource summary">
        <Summary title="Drivers that fit" value={`${drivers.filter(({ verdict }) => verdict === "yes").length} of ${drivers.length}`} />
        <Summary title="Routes usable" value={`${routes.filter(({ verdict }) => verdict === "yes").length} of ${routes.length}`} />
        <Summary title="Load" value={fleet.shipments.length ? `${loadKg} kg` : "—"} hint={fleet.shipments.length ? `${fleet.shipments.length} parcel${fleet.shipments.length === 1 ? "" : "s"}` : "Not documented"} />
        <Summary title="Evidence" value={evidence ? (evidence.fresh ? "Fresh" : "Stale") : "Unavailable"} hint={evidence ? formatDate(evidence.observedAt) : undefined} />
      </section>

      <section className="card space-y-2 p-4">
        <h3 className="font-black">Parcels in this load</h3>
        {fleet.shipments.length ? <>
          <div className="hidden overflow-x-auto sm:block"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-600"><tr><th className="py-2 pr-3">Tracking</th><th className="py-2 pr-3">Weight</th><th className="py-2 pr-3">Vehicle</th><th className="py-2 pr-3">Driver</th><th className="py-2">Route</th></tr></thead>
            <tbody className="divide-y">{fleet.shipments.map((item) => <tr key={item.id}>
              <td className="py-2 pr-3 font-semibold">{item.trackingId}</td><td className="py-2 pr-3 tabular-nums">{item.weightKg} kg</td><td className="py-2 pr-3">{item.vehicleId}</td>
              <td className="py-2 pr-3">{item.driverId || <span className="text-slate-500">Unassigned</span>}</td><td className="py-2">{item.routeId}</td>
            </tr>)}</tbody>
          </table></div>
          <ul className="divide-y sm:hidden">{fleet.shipments.map((item) => <li key={item.id} className="py-2 text-sm">
            <p className="font-semibold">{item.trackingId} · {item.weightKg} kg</p>
            <p className="text-slate-600">{item.vehicleId} · {item.driverId || "Driver unassigned"} · {item.routeId}</p>
          </li>)}</ul>
        </> : <Empty>No fleet assignments are documented for this case.</Empty>}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card space-y-2 p-4">
          <h3 className="font-black">Drivers</h3>
          {drivers.length ? <ul className="divide-y">{drivers.map((driver) => <li className="space-y-2 py-3 text-sm" key={driver.id}>
            <div className="flex flex-wrap items-center justify-between gap-2"><strong>{driver.name} <span className="font-normal text-slate-600">· {driver.id}</span></strong><VerdictTag verdict={driver.verdict} yes="Can take load" no="Cannot take load" /></div>
            <CapacityBar free={driver.remainingKg} capacity={driver.vehicleCapacityKg} load={loadKg} />
            <p className="text-slate-600">{driver.vehicleId} · {driver.registration} · Driver {driver.available ? "available" : "unavailable"} · Vehicle {driver.vehicleAvailable ? "available" : "unavailable"} · {driver.dutyMinutes == null ? "Duty time unverified" : `${duration(driver.dutyMinutes)} duty left`}</p>
            <Reasons items={driver.exclusions} />
          </li>)}</ul> : <Empty>No drivers are documented for this case.</Empty>}
        </section>

        <section className="card space-y-2 p-4">
          <h3 className="font-black">Routes</h3>
          {fleet.originalRoutes.map(({ id, details }) => <div key={id} className="rounded-xl bg-slate-50 p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2"><strong>{id} <span className="font-normal text-slate-600">· current route</span></strong>{details && <span className="font-bold tabular-nums">{duration(details.minutes)} · {details.distanceKm} km</span>}</div>
            {details && <p className="mt-1 text-slate-600">{details.stops.join(" → ")}</p>}
          </div>)}
          {routes.length ? <ul className="divide-y">{routes.map((route) => {
            const diff = baseline && route.spec ? route.spec.minutes - baseline.minutes : undefined;
            return <li className="space-y-1 py-3 text-sm" key={route.id}>
              <div className="flex flex-wrap items-center justify-between gap-2"><strong>{route.id} <span className="font-normal text-slate-600">· {route.name}</span></strong><VerdictTag verdict={route.verdict} yes="Can use" no="Cannot use" /></div>
              {route.spec && <p><span className="font-bold tabular-nums">{duration(route.spec.minutes)}</span> · {route.spec.distanceKm} km
                {diff != null && diff !== 0 && <span className={`ml-1 font-semibold ${diff < 0 ? "text-emerald-700" : "text-slate-600"}`}>({duration(diff)} {diff < 0 ? "faster" : "slower"} than current)</span>}</p>}
              {route.spec && <p className="text-slate-600">{route.spec.stops.join(" → ")}</p>}
              <Reasons items={route.exclusions} />
            </li>;
          })}</ul> : <Empty>No other routes are available for this case.</Empty>}
        </section>
      </div>
    </>}
  </div>;
}
