import { NextResponse } from "next/server";
import pdf from "pdf-parse";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a PDF file." }, { status: 400 });
  if (file.type !== "application/pdf") return NextResponse.json({ error: "Only PDF files are accepted." }, { status: 400 });
  if (file.size > 5 * 1024 * 1024) return NextResponse.json({ error: "PDF must be 5 MB or smaller." }, { status: 400 });
  const result = await pdf(Buffer.from(await file.arrayBuffer()));
  const text = result.text.trim();
  const missing = ["courier", "price or total", "delivery estimate"].filter((field) => field === "courier" ? !/(j&t|dhl|pos malaysia|ninja|courier)/i.test(text) : field.startsWith("price") ? !/(rm\s?\d|total)/i.test(text) : !/(day|eta|delivery)/i.test(text));
  return NextResponse.json({ fileName: file.name, pageCount: result.numpages, text, missing, confidence: missing.length ? "Requires review" : "Fields detected", notice: "Text was extracted only. Values were not invented or automatically converted into a quotation." });
}
