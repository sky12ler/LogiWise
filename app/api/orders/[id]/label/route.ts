import { db } from "@/lib/db";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const order = await db.smeOrder.findFirst({
    where: { id, organisation: { name: "HappyMart Store", type: "SME" } },
    select: { orderNumber: true, courier: true, origin: true, destination: true, postcode: true,
      requests: { select: { reference: true, trackingId: true, status: true, confirmedAt: true, serviceCode: true } } },
  });
  const booking = order?.requests[0];
  if (!order || !booking?.confirmedAt || !booking.trackingId || booking.status !== "DEMO_CONFIRMED") {
    return Response.json({ error: "A confirmed mock booking is required to retrieve a demo label." }, { status: 404 });
  }
  const text = [
    "LOGIWISE DEMO SHIPPING LABEL", "Synthetic record for prototype use",
    `Order: ${order.orderNumber}`, `Booking: ${booking.reference}`, `Tracking: ${booking.trackingId}`,
    `Courier: ${order.courier || "Not supplied"} · ${booking.serviceCode}`,
    `Origin: ${order.origin || "Not supplied"}`, `Destination: ${[order.destination, order.postcode].filter(Boolean).join(" ")}`,
    `Confirmed: ${booking.confirmedAt.toISOString()}`,
  ].join("\n");
  return new Response(text, { headers: {
    "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": 'attachment; filename="logiwise-demo-label.txt"', "Cache-Control": "no-store",
  } });
}
