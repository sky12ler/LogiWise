import { db } from "@/lib/db";
import { extractPdf } from "@/lib/document-extraction";
import { quotationClarification } from "@/lib/quotation-analysis";
import { demoQuotationText, findQuotationReview, quotationReview } from "@/lib/quotation-reviews";
import { smeOrganisation } from "@/lib/sme-orders";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (id) {
    const review = await findQuotationReview(id);
    return review ? Response.json(review) : Response.json({ error: "Quotation review not found." }, { status: 404 });
  }
  const organisation = await smeOrganisation();
  return Response.json(await db.quotationReview.findMany({
    where: { organisationId: organisation.id }, select: { id: true, fileName: true, createdAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20,
  }));
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return Response.json({ error: "Provide a quotation PDF." }, { status: 400 });
  const scenario = form.get("demo");
  const document = scenario === "complete" || scenario === "incomplete" || scenario === "conflicting"
    ? { fileName: `PartyRock synthetic quotation · ${scenario}`, pageCount: 0, text: demoQuotationText(scenario) }
    : await extractPdf(form.get("file"));
  if ("error" in document) return Response.json({ error: document.error }, { status: 400 });
  const organisation = await smeOrganisation();
  const row = await db.quotationReview.create({
    data: { organisationId: organisation.id, fileName: document.fileName, extractedText: document.text, pageCount: document.pageCount, clarification: {} },
  });
  return Response.json(quotationReview(row), { status: 201 });
}

export async function PATCH(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return Response.json({ error: "Choose a quotation review." }, { status: 400 });
  const clarified = quotationClarification.safeParse(await request.json().catch(() => null));
  if (!clarified.success) return Response.json({ error: "Provide a valid budget in MYR and a delivery timeframe between 1 and 90 days." }, { status: 400 });
  const organisation = await smeOrganisation();
  const previous = await db.quotationReview.findFirst({ where: { id, organisationId: organisation.id } });
  if (!previous) return Response.json({ error: "Quotation review not found." }, { status: 404 });
  const revision = await db.quotationReview.create({
    data: { organisationId: organisation.id, fileName: previous.fileName, extractedText: previous.extractedText, pageCount: previous.pageCount, clarification: clarified.data },
  });
  return Response.json(quotationReview(revision));
}
