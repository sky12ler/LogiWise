import { db, ensureSeeded } from "@/lib/db";
import { ensureDemoFleet } from "@/lib/demo-fleet";
import { parseIncidentDocument } from "@/lib/incident-document";
import { extractPdf } from "@/lib/document-extraction";
import { demoIncidentCandidates, demoIncidentSources } from "@/lib/demo-incidents";
import { importIncidents } from "@/lib/incident-intake";

export async function POST(request: Request) {
  const multipart = request.headers.get("content-type")?.startsWith("multipart/form-data");
  const form = multipart ? await request.formData().catch(() => null) : null;
  const document = multipart ? await extractPdf(form?.get("file") ?? null) : null;
  if (document && "error" in document) return Response.json({ error: document.error }, { status: 400 });
  const payload = document ? { rows: parseIncidentDocument(document.text), source: "BATCH_PDF", preview: form?.get("preview") === "true" }
    : await request.json().catch(() => null);
  if (!payload || typeof payload !== "object") return Response.json({ error: "Provide incident records." }, { status: 400 });
  const sync = demoIncidentSources.includes(payload.source);
  const preview = payload.preview === true;
  const candidates: unknown[] = sync ? demoIncidentCandidates(payload.source)
    : Array.isArray(payload.rows) ? payload.rows : Array.isArray(payload) ? payload : [payload];
  if (payload.example !== undefined && (!sync || typeof payload.example !== "string" || payload.example.length > 80)) {
    return Response.json({ error: "Choose an example from a demo source." }, { status: 400 });
  }
  const items = payload.example ? candidates.filter((item) => item && typeof item === "object" && "incidentNumber" in item && item.incidentNumber === payload.example) : candidates;
  if (payload.example && !items.length) return Response.json({ error: "This demo incident is unavailable." }, { status: 404 });
  if (!items.length || items.length > 100) return Response.json({ error: document ? "No supported incident sections were found. Use a text PDF with incident headings and labelled details, or import CSV." : "Provide between 1 and 100 incidents." }, { status: 400 });
  await ensureSeeded();
  const organisation = await db.organisation.findFirstOrThrow({ where: { type: "LOGISTICS", name: "SwiftTrack Logistics" } });
  await ensureDemoFleet();
  const result = await db.$transaction((tx) => importIncidents(tx, organisation.id, items, {
    sync, preview, rowsImport: Array.isArray(payload.rows), referenceSource: payload.source === "REFERENCE_DEMO", document,
  }), { timeout: 15_000 });
  return Response.json(result, { status: result.imported ? 201 : 200 });
}
