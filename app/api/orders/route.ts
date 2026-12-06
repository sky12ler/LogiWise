import { z } from "zod";
import { importOrders, ordersWithAnalysis } from "@/lib/sme-orders";
import { databaseUnavailable } from "@/lib/db";

const schema = z.object({
  source: z.enum(["DEMO_API", "BUSINESS_DEMO", "RISK_DEMO", "TRADEOFF_DEMO", "LIFECYCLE_DEMO", "SOURCE_DEMO", "SAMPLE", "CSV", "MANUAL"]),
  rows: z.array(z.unknown()).max(100).default([]),
  preview: z.boolean().default(false),
  example: z.string().trim().max(80).optional(),
});

export async function GET() {
  try {
    return Response.json(await ordersWithAnalysis());
  } catch (problem) {
    return databaseUnavailable("load orders", problem);
  }
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose an import source and provide up to 100 records." }, { status: 400 });
  const { source, rows, preview, example } = parsed.data;
  if (example && (source === "CSV" || source === "MANUAL")) return Response.json({ error: "Choose an example from a demo source." }, { status: 400 });
  if (["CSV", "MANUAL"].includes(source) && !rows.length) return Response.json({ error: "Supply at least one order." }, { status: 400 });
  try {
    const result = await importOrders(source, rows, preview, example);
    if (example && !result.rows.length) return Response.json({ error: "This demo order is unavailable." }, { status: 404 });
    return Response.json(result, { status: result.imported ? 201 : 200 });
  } catch (problem) {
    return databaseUnavailable("import orders", problem);
  }
}
