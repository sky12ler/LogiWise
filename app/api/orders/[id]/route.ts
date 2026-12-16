import { Prisma } from "@logiwise/prisma";
import { applyOrderAction, loadOrderEmailFacts, orderActionSchema } from "@/lib/sme-orders";
import { clientKey } from "@/lib/ai/rate-limit";
import { draftCustomerEmail, type EmailDraftOutcome } from "@/lib/customer-email-draft";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const parsed = orderActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose a valid corrective action." }, { status: 400 });
  const { id } = await params;
  try {
    // Generate reply: Bedrock writes the email before the transaction; applyOrderAction re-checks the facts before saving.
    let emailDraft: EmailDraftOutcome | null = null;
    if (parsed.data.action === "DRAFT_CUSTOMER" && parsed.data.value !== "CLARIFICATION") {
      const facts = await loadOrderEmailFacts(id);
      if (facts) emailDraft = await draftCustomerEmail(facts, clientKey(request), request.signal);
    }
    const result = await applyOrderAction(id, parsed.data, { emailDraft });
    return Response.json(result, { status: "error" in result ? 409 : 200 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return Response.json({ error: "Order not found." }, { status: 404 });
    console.error(JSON.stringify({ event: "sme_action_failed", orderId: id, action: parsed.data.action, code: error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "UNEXPECTED" }));
    return Response.json({ error: "The action could not be saved. Check the current order before retrying." }, { status: 503 });
  }
}
