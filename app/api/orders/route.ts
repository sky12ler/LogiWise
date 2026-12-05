import { z } from "zod";
import { importOrders, ordersWithAnalysis } from "@/lib/sme-orders";

const schema = z.object({
  source: z.enum(["DEMO_API", "BUSINESS_DEMO", "RISK_DEMO", "TRADEOFF_DEMO", "LIFECYCLE_DEMO", "SOURCE_DEMO", "SAMPLE", "CSV", "MANUAL"]),
  rows: z.array(z.unknown()).max(100).default([]),
  preview: z.boolean().default(false),
});

export async function GET() {
  return Response.json(await ordersWithAnalysis());
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose an import source and provide up to 100 records." }, { status: 400 });
  const { source, rows, preview } = parsed.data;
  if (["CSV", "MANUAL"].includes(source) && !rows.length) return Response.json({ error: "Supply at least one order." }, { status: 400 });
  const result = await importOrders(source, rows, preview);
  return Response.json(result, { status: result.imported ? 201 : 200 });
}
