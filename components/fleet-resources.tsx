"use client";

import { useEffect, useState } from "react";
import type { fleetContext } from "@/lib/demo-fleet";
import { formatDate } from "@/lib/utils";
import { Badge, Button, Empty } from "./ui";

type Fleet = Awaited<ReturnType<typeof fleetContext>>;

export function FleetResources({ incidents }: { incidents: { id: string; incidentNumber: string; category: string }[] }) {
  const [caseId, setCaseId] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; fleet?: Fleet; error?: string }>();
  const key = `${caseId}:${attempt}`;
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(caseId ? `/api/fleet?case=${encodeURIComponent(caseId)}` : "/api/fleet", { signal: controller.signal });
        if (!response.ok) throw new Error("The fleet source is unavailable. Retry or choose another scope.");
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
  return <div className="space-y-4">
    <section className="card space-y-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-black">SwiftTrack resource evidence</h3><Badge tone="orange">Synthetic operational data</Badge></div>
      <label className="block max-w-md"><span className="label">Resource scope</span><select className="field" value={caseId} onChange={(event) => setCaseId(event.target.value)}>
        <option value="">Default breakdown load</option>{incidents.map((incident) => <option key={incident.id} value={incident.id}>{incident.incidentNumber} · {incident.category}</option>)}
      </select></label>
      <p className="text-sm text-slate-600">Eligibility and available payload apply to the selected load. Dispatch, duty and route facts come from the demo source.</p>
    </section>
    {!current && <p role="status">Retrieving fleet evidence…</p>}
    {current?.error && <div role="alert" className="decision-warning">{current.error} <Button variant="secondary" onClick={() => setAttempt((value) => value + 1)}>Retry fleet evidence</Button></div>}
    {fleet && <>
      <section className="card space-y-2 p-4">
        <h3 className="font-black">Assignments and transfer point</h3>
        {fleet.shipments.length ? <ul className="divide-y">{fleet.shipments.map((item) => <li className="py-2 text-sm" key={item.id}>{item.trackingId} · {item.weightKg} kg · {item.vehicleId} · {item.driverId || "Driver unassigned"} · {item.routeId}</li>)}</ul>
          : <Empty>No fleet assignments are documented for this scope.</Empty>}
        <p className="text-sm">{fleet.telemetry ? `${fleet.telemetry.name} · ${fleet.telemetry.transferBay} · ${fleet.telemetry.fresh ? "Fresh demo dispatch evidence" : "Stale dispatch evidence"} · ${formatDate(fleet.telemetry.observedAt)}` : "Transfer or hub location evidence is unavailable for this scope."}</p>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card space-y-2 p-4">
          <h3 className="font-black">Drivers and vehicles</h3>
          <ul className="divide-y">{fleet.drivers.map((driver) => <li className="space-y-1 py-3 text-sm" key={driver.id}>
            <strong>{driver.name} · {driver.id}</strong> <Badge tone={driver.eligible ? "green" : "orange"}>{driver.eligible ? "Eligible" : "Requires review"}</Badge>
            <p>{driver.vehicleId} · {driver.registration} · {driver.remainingKg} kg free of {driver.vehicleCapacityKg} kg</p>
            <p>Driver {driver.available ? "available" : "unavailable"} · Vehicle {driver.vehicleAvailable ? "available" : "unavailable"} · {driver.dutyMinutes == null ? "Duty unverified" : `${driver.dutyMinutes} min duty remaining`}</p>
            {driver.exclusions.length > 0 && <p className="text-slate-600">{driver.exclusions.join(" ")}</p>}
          </li>)}</ul>
        </section>
        <section className="card space-y-2 p-4">
          <h3 className="font-black">Routes and constraints</h3>
          {fleet.originalRoutes.map(({ id, details }) => <p key={id} className="text-sm"><strong>Current {id}</strong>{details && ` · ${details.distanceKm} km · ${details.minutes} min · ${details.stops.join(" → ")}`}</p>)}
          {fleet.candidates.length ? <ul className="divide-y">{fleet.candidates.map((item) => <li className="space-y-1 py-3 text-sm" key={item.id}>
            <strong>{item.id} · {item.name}</strong> <Badge tone={item.eligible ? "green" : "orange"}>{item.eligible ? "Feasible" : "Excluded"}</Badge>
            {item.spec && <p>{item.spec.distanceKm} km · {item.spec.minutes} min · {item.spec.stops.join(" → ")}</p>}
            {item.exclusions.length > 0 && <p className="text-slate-600">{item.exclusions.join(" ")}</p>}
          </li>)}</ul> : <Empty>No route candidates are available for this scope.</Empty>}
        </section>
      </div>
    </>}
  </div>;
}
