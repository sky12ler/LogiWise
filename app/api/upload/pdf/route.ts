import { db } from "@/lib/db";
import { bedrockConfig } from "@/lib/ai/bedrock";
import { clientKey, takeAiSlot, uploadLimit } from "@/lib/ai/rate-limit";
import { runAgent } from "@/lib/agents/run-agent";
import { quotationReader, readingToRuleText } from "@/lib/agents/quotation-reader";
import { extractPdf, readQuotationFile } from "@/lib/document-extraction";
import { quotationClarification } from "@/lib/quotation-analysis";
import { demoQuotationText, findQuotationReview, quotationReview, storedReading, type AiReading } from "@/lib/quotation-reviews";
import { malaysiaDate } from "@/lib/order-business";
import { smeOrganisation } from "@/lib/sme-orders";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (id) {
    const review = await findQuotationReview(id);
    return review ? Response.json(review) : Response.json({ error: "Quotation review not found." }, { status: 404 });
  }
  const organisation = await smeOrganisation();
  const rows = await db.quotationReview.findMany({
    where: { organisationId: organisation.id }, select: { id: true, fileName: true, createdAt: true, clarification: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 40,
  });
  // AI readings nobody confirmed are proposals, not history.
  return Response.json(rows.filter(({ clarification }) => { const ai = storedReading(clarification); return !ai || ai.confirmedAt; })
    .slice(0, 20).map(({ id: rowId, fileName, createdAt }) => ({ id: rowId, fileName, createdAt })));
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return Response.json({ error: "Provide a quotation PDF or photo." }, { status: 400 });
  const scenario = form.get("demo");
  const organisation = await smeOrganisation();
  const save = async (document: { fileName: string; pageCount: number; text: string }, ai?: AiReading) => {
    const row = await db.quotationReview.create({
      data: { organisationId: organisation.id, fileName: document.fileName, extractedText: document.text, pageCount: document.pageCount, clarification: ai ? { ai } : {} },
    });
    return Response.json(quotationReview(row), { status: 201 });
  };
  if (scenario === "complete" || scenario === "incomplete" || scenario === "conflicting") {
    return save({ fileName: `PartyRock synthetic quotation · ${scenario}`, pageCount: 0, text: demoQuotationText(scenario) });
  }

  const wait = takeAiSlot(`upload:${clientKey(request)}`, Date.now(), uploadLimit);
  if (wait) return Response.json({ error: `Too many uploads. Try again in ${wait} seconds.` }, { status: 429, headers: { "Retry-After": String(wait) } });

  const file = await readQuotationFile(form.get("file"));
  if ("error" in file) return Response.json({ error: file.error }, { status: 400 });
  const config = bedrockConfig();
  if (config) {
    const outcome = await runAgent(quotationReader, { attachment: file.attachment, today: malaysiaDate(new Date()) }, request.signal, { config });
    if (outcome.status === "OK") {
      const reading = outcome.result;
      if (reading.readable === "UNREADABLE" || !reading.couriers.length && !Object.keys(reading.fields).length) {
        return Response.json({ error: "The AI could not find a quotation in this file. Upload a clearer copy, or check that it is a courier quotation." }, { status: 422 });
      }
      return save({ fileName: file.fileName, pageCount: file.pageCount, text: readingToRuleText(reading) },
        { ...reading, model: outcome.meta.modelId, readAt: new Date().toISOString(), fileKind: file.attachment.kind === "document" ? "pdf" : "image" });
    }
    if (file.attachment.kind === "image") return Response.json({ error: `${outcome.message.replace(" Showing the rule-based result.", "")} Photos can only be read by AI; try again later or upload a text PDF.` }, { status: 503 });
  } else if (file.attachment.kind === "image") {
    return Response.json({ error: "Reading photos needs live AI, which is off. Upload a text PDF in the LogiWise quotation layout instead." }, { status: 400 });
  }
  // AI is off or failed: read a text PDF with the fixed-layout rules.
  const document = await extractPdf(form.get("file"));
  if ("error" in document) return Response.json({ error: document.error }, { status: 400 });
  return save(document);
}

export async function PATCH(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (!id) return Response.json({ error: "Choose a quotation review." }, { status: 400 });
  const organisation = await smeOrganisation();
  const previous = await db.quotationReview.findFirst({ where: { id, organisationId: organisation.id } });
  if (!previous) return Response.json({ error: "Quotation review not found." }, { status: 404 });
  const ai = storedReading(previous.clarification);
  // The seller checked the AI's values against the quotes and accepts them.
  if (url.searchParams.get("action") === "confirm") {
    if (!ai) return Response.json({ error: "Only AI-read quotations need confirming." }, { status: 400 });
    if (ai.confirmedAt) return Response.json(quotationReview(previous));
    const confirmed = await db.quotationReview.update({
      where: { id }, data: { clarification: { ...(previous.clarification as Record<string, unknown>), ai: { ...ai, confirmedAt: new Date().toISOString() } } },
    });
    return Response.json(quotationReview(confirmed));
  }
  const clarified = quotationClarification.safeParse(await request.json().catch(() => null));
  if (!clarified.success) return Response.json({ error: "Provide a valid budget in MYR and a delivery timeframe between 1 and 90 days." }, { status: 400 });
  if (ai && !ai.confirmedAt) return Response.json({ error: "Confirm or discard the AI-read values first." }, { status: 409 });
  const revision = await db.quotationReview.create({
    data: { organisationId: organisation.id, fileName: previous.fileName, extractedText: previous.extractedText, pageCount: previous.pageCount,
      clarification: { ...clarified.data, ...(ai ? { ai } : {}) } },
  });
  return Response.json(quotationReview(revision));
}

/** Discards an AI reading the seller did not accept. Confirmed reviews are history and stay. */
export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return Response.json({ error: "Choose a quotation review." }, { status: 400 });
  const organisation = await smeOrganisation();
  const row = await db.quotationReview.findFirst({ where: { id, organisationId: organisation.id } });
  if (!row) return Response.json({ error: "Quotation review not found." }, { status: 404 });
  const ai = storedReading(row.clarification);
  if (!ai || ai.confirmedAt) return Response.json({ error: "Only unconfirmed AI readings can be discarded." }, { status: 409 });
  await db.quotationReview.delete({ where: { id } });
  return Response.json({ discarded: true });
}
