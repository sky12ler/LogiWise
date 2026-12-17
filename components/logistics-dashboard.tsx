"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock3, FileSpreadsheet, FileText, FlaskConical, PencilLine, RefreshCw, RotateCcw, SlidersHorizontal } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { parseCsv } from "@/lib/csv";
import { getFeature, queueFiltersOf, type QueueFilters, type WorkspaceNavigation } from "@/lib/workspace-navigation";
import { FeatureExplorer, FeatureTabs, FilterChips, useFeatureExample } from "./workspace-features";
import { FleetResources } from "./fleet-resources";
import { incidentCategories, resolutionProgress } from "@/lib/resolution-plan";
import { rankIncidents } from "@/lib/incident-analysis";
import { formatDate } from "@/lib/utils";
import type { BootstrapData } from "./logiwise-app";
import { Badge, Button, Empty, focusSection, HeroMetric, IssueRow, issueIcon, MetricCard, PriorityBadge, priorityName, SearchField, ViewAll } from "./ui";
import { slaStatus } from "@/lib/sla";
import { AddMenu } from "./add-menu";
import { IncidentDetail, type IncidentActions } from "./incident-detail";
import { IncidentTable } from "./incident-table";
import { AuditReport } from "./audit-report";
import { AuditTable } from "./audit-table";
import { logisticsAuditEntries } from "@/lib/audit-trail";
import { useAssistantRecord } from "./assistant-workspace";
import { useNow } from "./use-now";
import { pruneRecent, rememberRecent } from "./recent-records";
import { rootCauseLabels, type RootCauseKey } from "@/lib/recovery-options";
import { attentionReason, causeOf, CaseTrend, DelayCauses, matchesStage, overviewFilterMatch, PriorityMix, stageOptions, stages } from "./operations-overview";
import { categoryDefinition } from "@/lib/incident-taxonomy";
import { caseCanUse, caseChose, type RecoveryMethodId } from "@/lib/recovery-methods";

type Incident = BootstrapData["incidents"][number];
type ImportReport = { imported: number; duplicate: number; invalid: number; incidents: { id: string }[]; rows: { row: number; status: string; note: string; incidentNumber?: string; priority?: string }[] };
type DemoResetReport = { rebuilt: string[]; left: { number: string; reason: string }[]; userRecords: number };
/** Shows the reset result in the existing report panel: what was rebuilt and what was left alone, with the reason. */
const resetReport = ({ rebuilt, left }: DemoResetReport): ImportReport => ({
  imported: rebuilt.length, duplicate: 0, invalid: 0, incidents: [],
  rows: [...rebuilt.map((number) => ({ status: "REBUILT", note: number })), ...left.map(({ number, reason }) => ({ status: "LEFT_UNCHANGED", note: `${number}: ${reason}` }))]
    .map((row, index) => ({ ...row, row: index + 1 })),
});
const categories = [...incidentCategories];
const label = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/^./, (char) => char.toUpperCase());
const priorityOf = (incident: Incident) => incident.analysis.priority;
const queueChips = [["ALL", "All"], ["ATTENTION", "Needs attention"], ["HIGH", "High"], ["MEDIUM", "Medium"], ["LOW", "Low"], ["REQUIRES_REVIEW", "Missing info"], ["SLA_RISK", "SLA at risk"], ["PENDING", "Pending action"]] as const;
const queueChipKeys: readonly string[] = queueChips.map(([key]) => key);

async function json<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || "The service could not complete the request.");
  return data;
}

export function LogisticsDashboard({ data, refresh, navigation }: {
  data: BootstrapData; refresh: () => Promise<BootstrapData | undefined>; navigation: WorkspaceNavigation;
}) {
  const { route, navigate } = navigation;
  const feature = getFeature("LOGISTICS", route.feature);
  // Every queue filter is read from the URL (see QueueFilters); unknown values fall back to "All".
  const priority = queueChipKeys.includes(route.filter || "") ? route.filter! : "ALL";
  const stage = stageOptions.some(([key]) => key === route.stage) ? route.stage! : "ALL";
  const search = route.q || "";
  const [batch, setBatch] = useState<string[]>([]);
  const category = categories.includes(route.category || "") ? route.category! : "ALL";
  const cause = route.cause && route.cause in rootCauseLabels ? route.cause : "ALL";
  /** Changes some queue filters and keeps the rest. */
  const setFilters = (next: QueueFilters, replace = false) => navigate({ view: "incident-queue", ...queueFiltersOf(route), ...next }, { replace });
  const [hideResolved, setHideResolved] = useState(true);
  const [moreFilters, setMoreFilters] = useState(false);
  const [demoTools, setDemoTools] = useState(false);
  const [manual, setManual] = useState(false);
  const [intakeCategory, setIntakeCategory] = useState("Delay");
  const [preview, setPreview] = useState<{ rows?: unknown[]; file?: File; report: ImportReport }>();
  const [report, setReport] = useState<ImportReport>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const week = useMemo(() => {
    const end = new Date();
    end.setUTCHours(0, 0, 0, 0);
    return Array.from({ length: 7 }, (_, index) => {
      const key = new Date(end.getTime() - (6 - index) * 86400000).toISOString().slice(0, 10);
      return {
        day: key.slice(5),
        imported: data.incidents.filter((incident) => incident.createdAt.slice(0, 10) === key).length,
        resolved: data.incidents.filter((incident) => incident.actions.some((action) => action.actionType === "RESOLVE" && action.createdAt?.slice(0, 10) === key)).length,
      };
    });
  }, [data.incidents]);

  // SLA countdowns, the SLA-at-risk count and the queue order follow the live clock.
  const now = useNow();
  const queue = useMemo(() => rankIncidents(data.incidents.filter((incident) => !batch.length || batch.includes(incident.incidentNumber)), now), [data.incidents, batch, now]);
  const ranks = useMemo(() => new Map(queue.map((incident, index) => [incident.id, index + 1])), [queue]);
  // Dropdowns and search narrow the list first; the chip counts are taken from that list, so each count is what clicking the chip shows.
  const narrowed = useMemo(() => queue.filter((incident) => {
    const keyword = `${incident.incidentNumber} ${incident.trackingId} ${incident.category} ${incident.assignedStaff || ""}`.toLowerCase();
    return keyword.includes(search.trim().toLowerCase())
      && (stage === "ALL" || matchesStage(incident, stage))
      && (category === "ALL" || (categoryDefinition(incident.category)?.label ?? incident.category) === category)
      && (cause === "ALL" || causeOf(incident) === cause)
      && (!hideResolved || stage === "RESOLVED" || incident.status !== "RESOLVED");
  }), [queue, search, stage, category, cause, hideResolved]);
  const incidents = useMemo(() => narrowed.filter((incident) => matchesCaseFilter(incident, priority, now)), [narrowed, priority, now]);
  const selected = data.incidents.find((incident) => incident.id === route.record);
  // Sidebar "Recently opened": remember the incident being viewed, and forget incidents that no longer exist.
  useEffect(() => {
    if (selected) rememberRecent("LOGISTICS", { id: selected.id, label: selected.incidentNumber, detail: selected.category });
  }, [selected?.id, selected?.incidentNumber, selected?.category]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { pruneRecent("LOGISTICS", (id) => data.incidents.some((incident) => incident.id === id)); }, [data.incidents]);
  useAssistantRecord(selected?.id, selected?.incidentNumber);
  const pick = (id: string) => {
    setError("");
    setNotice("");
    navigate({ view: "incident-queue", ...queueFiltersOf(route), record: id });
    focusSection("incident-title", { scroll: false });
  };
  // Opens a case from the audit report at the approval and execution stage, where its next step is recorded.
  const openCase = (id: string, caseStage: 2 | 3) => {
    setError("");
    setNotice("");
    navigate({ view: "incident-queue", record: id });
    focusSection(caseStage === 3 ? "recovery-approval" : "incident-title");
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (problem) { setError(problem instanceof Error ? problem.message : "Action failed."); }
    finally { setBusy(false); }
  };
  const sendIncidents = (payload: unknown, signal?: AbortSignal) => json<ImportReport>("/api/incidents", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal,
  });
  const examples = useFeatureExample("LOGISTICS", navigation, async ({ fixture }, signal) => {
    if (!fixture) throw new Error("This recovery method has no demo example.");
    const findCase = (workspace?: BootstrapData) => workspace?.incidents.find(({ incidentNumber, analysis }) =>
      incidentNumber === fixture.reference && analysis.source === "Synthetic demo");
    let incident = findCase(data);
    if (!incident) {
      await sendIncidents({ source: fixture.source, example: fixture.reference }, signal);
      if (!signal.aborted) incident = findCase(await refresh());
    }
    if (!incident) throw new Error("The saved example could not be opened. Its reference may belong to a different record.");
    setError("");
    setNotice("");
    return incident.id;
  });

  const sendPdf = (file: File, isPreview: boolean) => {
    const body = new FormData();
    body.set("file", file);
    body.set("preview", String(isPreview));
    return json<ImportReport>("/api/incidents", { method: "POST", body });
  };
  const submit = (payload: { source?: string; file?: File; rows?: unknown[] } | Record<string, FormDataEntryValue>) => run(async () => {
    const result = payload.file instanceof File ? await sendPdf(payload.file, false) : await sendIncidents(payload);
    setReport(result); setPreview(undefined);
    if (result.incidents.length) {
      await refresh();
      setManual(false);
      const batchImport = payload.file instanceof File || Array.isArray(payload.rows) || ["PLAYBOOK_DEMO", "REFERENCE_DEMO", "OPS_DEMO"].includes(String(payload.source || ""));
      setBatch(batchImport ? result.rows.flatMap((row) => row.incidentNumber ? [row.incidentNumber] : []) : []);
      if (!batchImport) pick(result.incidents[0].id);
      else { navigate({ view: "incident-queue" }); focusSection("incident-queue"); }
    }
    setNotice(`${result.imported} imported · ${result.duplicate} duplicate · ${result.invalid} invalid`);
  });
  const previewFile = (file: File) => run(async () => {
    if (!/\.csv$/i.test(file.name) || file.size > 1024 * 1024) throw new Error("Choose a CSV file up to 1 MB.");
    const parsed = parseCsv(await file.text(), []);
    const rows = parsed.map(({ values, error }) => error ? { incidentNumber: values.incidentNumber } : values);
    const result = await sendIncidents({ rows, preview: true });
    setPreview({ rows, report: { ...result, rows: result.rows.map((row, i) => ({ ...row, note: parsed[i]?.error || row.note })) } });
  });
  const previewPdf = (file: File) => run(async () => setPreview({ file, report: await sendPdf(file, true) }));
  const action: IncidentActions = async (name, value, protectedAction = false, confirmed = false) => {
    if (!selected) return;
    if (!value.trim()) { setError("Enter a finding or reason."); return; }
    const specific = ["REASSIGN_DRIVER", "REROUTE", "PRIORITISE_HUB_QUEUE", "RECORD_SLA_ESCALATION", "SCHEDULE_REDELIVERY", "ARRANGE_PICKUP", "ARRANGE_RETURN"].includes(name);
    if (protectedAction && !confirmed && !window.confirm(`Confirm ${label(name).toLowerCase()} for ${selected.incidentNumber}${specific ? ` using ${value}` : ""}?`)) return;
    let updated: Incident | undefined;
    await run(async () => {
      try {
        updated = await json<Incident>(`/api/incidents/${selected.id}`, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: name, value, approved: protectedAction }),
        });
      } catch (problem) {
        await refresh();
        throw problem;
      }
      await refresh();
      setNotice("Case history and audit trail updated.");
    });
    return updated;
  };

  const attach = (file: File) => run(async () => {
    if (!selected) return;
    const body = new FormData();
    body.set("file", file);
    await json(`/api/incidents/${selected.id}/evidence`, { method: "POST", body });
    await refresh();
    setNotice("Evidence attached to the case.");
  });
  const pending = data.incidents.filter((incident) => matchesCaseFilter(incident, "PENDING", now)).length;
  const openRanked = rankIncidents(data.incidents.filter((item) => item.status !== "RESOLVED"), now);
  // Blocked cases (Needs attention) first, then the rest by priority: every blocked case plus the top five overall.
  const priorityRows = [...openRanked.filter((item) => attentionReason(item)), ...openRanked.filter((item) => !attentionReason(item))]
    .filter((item, index) => index < 5 || attentionReason(item));
  const resetDemo = () => {
    if (!window.confirm("Reset demo data?\n\nThis rebuilds the synthetic SwiftTrack demo incidents that are in the queue now (the 5 starter cases, samples, playbook, PartyRock reference and advanced recovery demos, including LOG-01) with fresh dates. Their plans, actions, owners, notes and customer drafts are removed. The demo fleet's drivers, vehicles, routes and shipments go back to their starting values.\n\nCases you typed in or imported from CSV or PDF are not changed. Audit history is kept. Reset can run once a minute.")) return;
    void run(async () => {
      const result = await json<DemoResetReport>("/api/demo/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope: "LOGISTICS" }) });
      await refresh();
      setBatch([]);
      setReport(resetReport(result));
      setNotice(`Demo data reset · ${result.rebuilt.length} rebuilt · ${result.left.length} left unchanged · ${result.userRecords} added or imported case${result.userRecords === 1 ? "" : "s"} not touched`);
    });
  };
  // From the Overview, open the queue with exactly these filters (everything else reset).
  const toQueue = (filters: QueueFilters) => navigate({ view: "incident-queue", ...filters });
  /** Open cases, in priority order, whose incident type and root cause offer this recovery method. */
  const openCasesFor = (method: RecoveryMethodId) => rankIncidents(data.incidents.filter((record) => record.status !== "RESOLVED"
    && caseCanUse(method, record, categoryDefinition(record.category)?.key)), now);
  return <div className="mx-auto max-w-[1500px] space-y-5">
    {/* The top bar already names the current page, so only the Overview keeps its own heading. */}
    {route.view === "overview" && <header className="space-y-1">
      <p className="text-sm font-semibold text-slate-600">SwiftTrack Logistics · Demo Mode</p>
      <h2 className="text-2xl font-black sm:text-3xl">Delivery Exception Management</h2>
    </header>}
    {route.view === "overview" && <>
    <section data-tour="logistics-overview" className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" aria-label="Operations summary">
      <HeroMetric title="Open incidents" value={openRanked.length} total={data.incidents.length} unit="incidents" icon={AlertTriangle}
        label={`Open incidents: ${openRanked.length} out of ${data.incidents.length} incidents. Open the queue`} onClick={() => toQueue({})}
        stageColumns="grid-cols-2 sm:grid-cols-3 xl:grid-cols-5"
        stages={stages.map(([key, title, hint], index) => {
          const count = data.incidents.filter((incident) => matchesStage(incident, key)).length;
          return { key, title: `${index + 1}. ${title}`, count, label: `${title}: ${count} open incident${count === 1 ? "" : "s"}. ${hint}`, onClick: () => toQueue({ stage: key }) };
        })} />
      <div className="grid gap-3">
        <MetricCard title="SLA at risk" value={data.incidents.filter((i) => overviewFilterMatch(i, "SLA_RISK", now)).length} detail="8 hours or less left, or overdue" icon={Clock3} onClick={() => toQueue({ filter: "SLA_RISK" })} />
        <MetricCard title="Recovery actions pending" value={pending} detail="need your approval or next step" icon={CheckCircle2} onClick={() => toQueue({ filter: "PENDING" })} />
        <MetricCard title="High priority" value={data.incidents.filter((i) => priorityOf(i) === "HIGH" && i.status !== "RESOLVED").length} detail="open incidents" icon={AlertTriangle} onClick={() => toQueue({ filter: "HIGH" })} />
      </div>
    </section>
    <section className="card space-y-2 p-4" aria-labelledby="priority-incidents-title">
        {/* Priority incidents and Needs attention in one list: blocked cases first, in a red box with the reason; each row leads
            with the issue, the case number and the issue description. */}
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 id="priority-incidents-title" className="text-lg font-black">Priority incidents</h3>{openRanked.length > 0 && <ViewAll count={openRanked.length} onClick={() => toQueue({})} />}</div>
        {priorityRows.length ? <ul className="space-y-2">{priorityRows.map((item) => { const sla = slaStatus(item, now); const blocked = attentionReason(item); return <li key={item.id}
          className={blocked ? "rounded-xl border-2 border-red-300 bg-red-50" : "rounded-xl border border-slate-200"}><button type="button" className="decision-row" onClick={() => pick(item.id)}>
          <IssueRow icon={issueIcon(item.category)} title={item.category} reference={<b className="font-bold text-navy-950">{item.incidentNumber}</b>}
            impact={<span className="line-clamp-2">{item.description}</span>}
            urgency={<>{blocked && <Badge tone="red"><AlertTriangle aria-hidden className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />Needs attention · {blocked}</Badge>}
              {sla.state === "NONE" || sla.state === "RESOLVED" ? <PriorityBadge value={priorityOf(item)} /> : <Badge tone={sla.breached ? "red" : sla.atRisk ? "orange" : "slate"}>{sla.label}</Badge>}</>} />
        </button></li>; })}</ul>
        : <p className="text-sm text-slate-600">No open incidents. Import cases or try an example from Recovery Plans.</p>}
      </section>
    <div className="grid gap-4 lg:grid-cols-2">
      <PriorityMix incidents={data.incidents} choose={toQueue} />
      <DelayCauses incidents={data.incidents} choose={toQueue} />
    </div>
    <CaseTrend incidents={data.incidents} />
    {/* Hidden for now, as on the SME Overview: these only redirect (Add / Import and the sidebar already cover them) and sit below the fold.
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" onClick={() => { setManual(true); navigate({ view: "incident-queue" }); focusSection("single-incident"); }}>Import or add an incident</Button>
      <Button variant="ghost" onClick={() => navigate({ view: "recovery-plans" })}>Explore Recovery Plans</Button>
    </div>
    */}
    </>}
    {route.record && !selected && <Empty>This incident is unavailable in the logistics workspace. <Button variant="secondary" onClick={() => navigate({ view: "incident-queue" })}>Back to incident queue</Button></Empty>}
    {!selected && (error || notice) && <p role={error ? "alert" : "status"} className={`rounded-xl border p-3 text-sm font-semibold ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}
    {route.view === "incident-queue" && !selected && (manual || demoTools || preview || report) && <section id="single-incident" data-tour="logistics-import" tabIndex={-1} className="card decision-anchor space-y-3 p-3 sm:p-4">
      {demoTools && <div className="text-sm"><div className="flex items-center justify-between gap-2"><h4 className="font-bold">Developer / Demo Test Data</h4><Button variant="ghost" onClick={() => setDemoTools(false)}>Close</Button></div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button disabled={busy} variant="secondary" onClick={() => submit({ source: "PLAYBOOK_DEMO" })}><RefreshCw className="h-4 w-4" /> Sync demo incidents</Button>
          <Button disabled={busy} variant="secondary" onClick={() => submit({ source: "SAMPLE" })}>Try a sample incident</Button>
          <Button disabled={busy} variant="secondary" onClick={() => submit({ source: "REFERENCE_DEMO" })}>Load PartyRock 10-case queue</Button>
          <Button disabled={busy} variant="secondary" onClick={() => submit({ source: "DAMAGE_DEMO" })}>Try reported damage</Button>
          <Button disabled={busy} variant="secondary" onClick={() => submit({ source: "OPS_DEMO" })}>Load advanced recovery demos</Button>
          <Button disabled={busy} variant="secondary" onClick={resetDemo}><RotateCcw aria-hidden="true" className="h-4 w-4" /> Reset demo data</Button>
        </div>
        <p className="mt-1 text-xs text-slate-600">Reset rebuilds only the synthetic demo cases and fleet. Cases you added or imported stay as they are.</p>
      </div>}
      {manual && <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); const payload = Object.fromEntries(new FormData(event.currentTarget)); void submit(payload); }}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Input name="incidentNumber" title="Incident ID (optional)" /><Input name="trackingId" title="Shipment / tracking ID (if known)" />
          <label><span className="label">Issue type</span><select name="category" className="field" value={intakeCategory} onChange={(event) => setIntakeCategory(event.target.value)}>{categories.map((value) => <option key={value}>{value}</option>)}</select></label>
          <Input name="shipmentStatus" title="Current shipment status (if known)" /><Input name="customerImpact" title="Customer impact (optional)" />
          <Input name="slaHours" title="SLA hours remaining (optional)" type="number" />
          <label className="sm:col-span-2"><span className="label">Incident description</span><textarea name="description" className="field min-h-20" required minLength={8} /></label>
          <label><span className="label">Evidence or source note (optional)</span><textarea name="evidenceNote" className="field min-h-20" maxLength={2000} /></label>
          {["Vehicle breakdown", "Driver unavailable"].includes(intakeCategory) && <label><span className="label">Affected SwiftTrack vehicle</span><select name="affectedVehicleId" className="field"><option value="">Use tracking ID only</option><option value="ST-VAN-07">DEMO V07 · available breakdown case</option></select></label>}
        </div>
        <div className="flex gap-2"><Button type="submit" loading={busy}>Analyse incident</Button><Button type="button" variant="secondary" onClick={() => setManual(false)}>Cancel</Button></div>
      </form>}
      {(preview || report) && <div className="rounded-xl bg-slate-50 p-4"><h4 className="font-bold">{preview ? "Batch import preview" : "Import report"}</h4>
        <ul className="my-2 max-h-52 overflow-auto text-sm">{(preview?.report.rows || report?.rows)?.map((row) => <li className="border-b py-1" key={row.row}>Record {row.row} · {label(row.status)} · {row.note}</li>)}</ul>
        <div className="flex gap-2">{preview && <Button disabled={busy} onClick={() => submit({ rows: preview.rows, file: preview.file })}>Confirm import</Button>}<Button variant="secondary" onClick={() => { setPreview(undefined); setReport(undefined); }}>Close report</Button></div>
      </div>}
    </section>}
    {route.view === "recovery-plans" && (selected ? <>
      <FeatureTabs role="LOGISTICS" {...navigation} />
      {feature && <p className="text-sm font-semibold text-slate-600">{feature.label}</p>}
    </> : <FeatureExplorer role="LOGISTICS" navigation={navigation} examples={examples}
      choices={(item) => openCasesFor(item.id as RecoveryMethodId).map((record) => ({
        id: record.id, reference: record.incidentNumber,
        summary: `${record.category} · ${priorityName(record.analysis.priority)} · ${label(record.status)}${caseChose(item.id as RecoveryMethodId, record, categoryDefinition(record.category)?.key) ? " · plan uses this method" : ""}`,
      }))}
      stats={(item) => {
        const method = item.id as RecoveryMethodId;
        return { canUse: openCasesFor(method).length, chose: data.incidents.filter((record) => caseChose(method, record, categoryDefinition(record.category)?.key)).length };
      }} />)}
    {route.view === "incident-queue" && !selected && <section id="incident-queue" tabIndex={-1} aria-labelledby="incident-queue-title" className="card min-w-0 decision-anchor">
      <div className="space-y-3 border-b p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="incident-queue-title" data-tour="logistics-queue"><span className="text-2xl font-black tabular-nums text-navy-950 sm:text-3xl">{incidents.length}</span> <span className="text-base font-bold text-slate-600">incident{incidents.length === 1 ? "" : "s"}</span></h3>
          <div id="batch-import"><AddMenu busy={busy} items={[
            { label: "Add single incident", hint: "Type in one incident by hand", icon: PencilLine, onSelect: () => { setManual(true); focusSection("single-incident"); } },
            { label: "Import CSV", hint: "Import many incidents from a spreadsheet", icon: FileSpreadsheet, accept: ".csv,text/csv", onFile: (file) => void previewFile(file) },
            { label: "Import PDF", hint: "Read an incident report PDF", icon: FileText, accept: ".pdf,application/pdf", onFile: (file) => void previewPdf(file) },
            { label: "Demo data…", hint: "Load or reset sample incidents", icon: FlaskConical, divider: true, onSelect: () => { setDemoTools(true); focusSection("single-incident"); } },
          ]} /></div>
        </div>
        <FilterChips label="Filter incidents" value={priority} options={queueChips.map(([key, title]) => [key, title, narrowed.filter((item) => matchesCaseFilter(item, key, now)).length])}
          choose={(filter) => setFilters({ filter: filter === "ALL" ? undefined : filter })} />
        {/* On a phone the three menus fold behind a "Filters" button so the list starts sooner. */}
        <div className={`${moreFilters ? "grid" : "hidden"} gap-x-6 gap-y-3 pt-1 md:grid md:grid-cols-3`}>
          <label className="flex items-center gap-3 text-sm font-semibold"><span className="shrink-0">Stage</span><select className="field min-w-0 flex-1" value={stage} onChange={(event) => setFilters({ stage: event.target.value === "ALL" ? undefined : event.target.value })}><option value="ALL">All stages</option>{stageOptions.map(([key, title]) => <option key={key} value={key}>{title}</option>)}</select></label>
          <label className="flex items-center gap-3 text-sm font-semibold"><span className="shrink-0">Category</span><select className="field min-w-0 flex-1" value={category} onChange={(event) => setFilters({ category: event.target.value === "ALL" ? undefined : event.target.value })}><option value="ALL">All categories</option>{categories.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
          <label className="flex items-center gap-3 text-sm font-semibold"><span className="shrink-0">Root cause</span><select className="field min-w-0 flex-1" value={cause} onChange={(event) => setFilters({ cause: event.target.value === "ALL" ? undefined : event.target.value })}><option value="ALL">All root causes</option>{(Object.keys(rootCauseLabels) as RootCauseKey[]).map((item) => <option key={item} value={item}>{rootCauseLabels[item]}</option>)}</select></label>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Button variant="secondary" className="min-h-10 px-3 py-1.5 text-sm md:hidden" aria-expanded={moreFilters} onClick={() => setMoreFilters((open) => !open)}><SlidersHorizontal className="h-4 w-4" aria-hidden="true" />Filters{[stage, category, cause].filter((value) => value !== "ALL").length ? ` (${[stage, category, cause].filter((value) => value !== "ALL").length})` : ""}</Button>
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-4 w-4" checked={hideResolved} onChange={(event) => setHideResolved(event.target.checked)} /> Hide resolved</label>
          <SearchField label="Search cases" placeholder="Search ID, tracking, category or person" value={search} onChange={(value) => setFilters({ q: value || undefined }, true)} />
          {(batch.length > 0 || search || priority !== "ALL" || stage !== "ALL" || category !== "ALL" || cause !== "ALL") && <Button variant="ghost" onClick={() => { setBatch([]); navigate({ view: "incident-queue" }); }}>Clear filters</Button>}
        </div>
      </div>
      {incidents.length ? <IncidentTable incidents={incidents} ranks={ranks} busy={busy} pick={pick} />
        : <div className="p-4"><Empty>{data.incidents.length ? "No incidents match these filters." : "Load demo incidents or import a CSV or PDF to begin."}</Empty></div>}
    </section>}
    {selected && <section id="case-management" className="card min-w-0 decision-anchor p-3 sm:p-5" aria-labelledby="incident-title">
      <IncidentDetail key={selected.id} incident={selected} busy={busy} action={action} attach={attach} refresh={refresh} featureId={feature?.id}
        error={error} notice={notice} back={() => navigate({ view: route.view, feature: route.feature, ...queueFiltersOf(route) })} />
    </section>}
    {route.view === "audit" && <AuditReport refresh={refresh} openCase={openCase} />}
    {route.view === "fleet" && <FleetResources incidents={data.incidents} caseId={route.fleetCase || ""}
      chooseCase={(id) => navigate({ view: "fleet", fleetCase: id || undefined }, { replace: true })} openCase={pick} />}
    {route.view === "activity" && <>
      <AuditTable refLabel="Incident" rows={logisticsAuditEntries(data.incidents).map((entry) => ({ ...entry, open: () => pick(entry.refId) }))}
        emptyText="Saved approvals, recovery actions and communications appear here." />
      <details className="card p-4"><summary className="cursor-pointer font-bold">Audit history</summary>
        <ul className="mt-2 divide-y">{data.audits.map((entry) => <li key={entry.id} className="py-2 text-sm">{label(entry.action)} · {label(entry.outcome)} · {formatDate(entry.createdAt)}</li>)}</ul>
      </details>
    <details className="card scroll-mt-24 p-5" id="analytics"><summary className="cursor-pointer font-black">Analytics · Case activity</summary><div className="h-56"><ResponsiveContainer width="100%" height="100%"><AreaChart data={week}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="day" /><YAxis allowDecimals={false} /><Tooltip /><Area dataKey="imported" stroke="#ff6417" fill="#ff6417" fillOpacity={0.15} /><Area dataKey="resolved" stroke="#059669" fill="#059669" fillOpacity={0.12} /></AreaChart></ResponsiveContainer></div></details>
    <details className="card scroll-mt-24 p-5" id="settings"><summary className="cursor-pointer font-black">Settings & integrations</summary><p className="text-sm text-slate-600">SwiftTrack Logistics · Operations demo role · Provider messaging disconnected</p></details>
    </>}
  </div>;
}

function matchesCaseFilter(incident: Incident, filter: string, now: Date) {
  if (filter === "ALL") return true;
  const overview = overviewFilterMatch(incident, filter, now);
  if (overview !== undefined) return overview;
  if (filter !== "PENDING") return priorityOf(incident) === filter;
  if (incident.status === "RESOLVED") return false;
  const progress = resolutionProgress(incident.analysis.plan, incident.actions);
  return !progress.approved || Boolean(progress.next);
}

function Input({ name, title, required, type = "text" }: { name: string; title: string; required?: boolean; type?: string }) {
  return <label><span className="label">{title}</span><input name={name} className="field" type={type} required={required} min={type === "number" ? 0 : undefined} /></label>;
}
