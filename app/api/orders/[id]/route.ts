import { Prisma } from "@logiwise/prisma";
import { applyOrderAction, orderActionSchema } from "@/lib/sme-orders";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const parsed = orderActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose a valid corrective action." }, { status: 400 });
  const { id } = await params;
  try {
    const result = await applyOrderAction(id, parsed.data);
    return Response.json(result, { status: "error" in result ? 409 : 200 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return Response.json({ error: "Order not found." }, { status: 404 });
    console.error(JSON.stringify({ event: "sme_action_failed", orderId: id, action: parsed.data.action, code: error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "UNEXPECTED" }));
    return Response.json({ error: "The action could not be saved. Check the current order before retrying." }, { status: 503 });
  }
}
