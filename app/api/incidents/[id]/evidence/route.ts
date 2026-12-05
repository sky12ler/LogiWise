import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { db } from "@/lib/db";

const storage = () => join(process.cwd(), ".logiwise-evidence");
const scope = (id: string) => ({ id, organisation: { type: "LOGISTICS" } });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const incident = await db.incident.findFirst({ where: scope(id), select: { status: true } });
  if (!incident || incident.status === "RESOLVED") return Response.json({ error: "Choose an open Logistics case." }, { status: 409 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || !file.size || file.size > 4 * 1024 * 1024) {
    return Response.json({ error: "Choose a JPEG, PNG or PDF up to 4 MB." }, { status: 400 });
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const magic = bytes.subarray(0, 8).toString("hex");
  const mimeType = magic.startsWith("ffd8ff") ? "image/jpeg"
    : magic === "89504e470d0a1a0a" ? "image/png"
      : bytes.subarray(0, 5).toString() === "%PDF-" ? "application/pdf" : null;
  if (!mimeType) return Response.json({ error: "The file is not a supported JPEG, PNG or PDF." }, { status: 400 });
  const evidenceId = randomUUID();
  const name = file.name.replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 120) || "evidence";
  const path = join(storage(), evidenceId);
  await mkdir(storage(), { recursive: true });
  await writeFile(path, bytes, { flag: "wx" });
  try {
    const saved = await db.$transaction(async (tx) => {
      const active = await tx.incident.findFirst({ where: { ...scope(id), status: { not: "RESOLVED" } }, select: { id: true } });
      if (!active) return null;
      const evidence = await tx.incidentEvidence.create({ data: { id: evidenceId, incidentId: id, fileName: name, mimeType } });
      await tx.incidentAction.create({ data: { incidentId: id, actionType: "EVIDENCE_UPLOADED", details: name, approvalState: "NOT_REQUIRED" } });
      await tx.auditEvent.create({ data: { action: "EVIDENCE_UPLOADED", demoRole: "LOGISTICS", entityType: "INCIDENT", entityId: id, outcome: "SUCCESS", newState: JSON.stringify({ evidenceId, mimeType }) } });
      return evidence;
    });
    if (saved) return Response.json(saved, { status: 201 });
    await unlink(path);
    return Response.json({ error: "The case is no longer open." }, { status: 409 });
  } catch {
    await unlink(path).catch(() => undefined);
    return Response.json({ error: "The attachment could not be saved." }, { status: 503 });
  }
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const fileId = new URL(request.url).searchParams.get("file");
  if (!fileId || !/^[0-9a-f-]{36}$/i.test(fileId)) return new Response(null, { status: 404 });
  const evidence = await db.incidentEvidence.findFirst({ where: { id: fileId, incident: scope(id) } });
  if (!evidence) return new Response(null, { status: 404 });
  const bytes = await readFile(join(storage(), evidence.id)).catch(() => null);
  if (!bytes) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(bytes), { headers: { "Content-Type": evidence.mimeType, "Content-Disposition": `attachment; filename="${evidence.fileName}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}
