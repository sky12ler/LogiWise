import type { ConditionId } from "./sme-conditions";

/**
 * Starter ideas for each seller problem, in plain language. They are shown when live AI is off,
 * and given to the AI as a starting point so its suggestions stay practical for a small seller.
 */
export const problemIdeas: Record<ConditionId, { problem: string; ideas: string[] }> = {
  1: { problem: "Some order details are missing", ideas: [
    "Message the customer to confirm the missing address, postcode or phone number before you ship.",
    "Check the original order in your shop platform: the detail may be there but did not import.",
    "Weigh and measure the parcel yourself if the size or weight is missing.",
  ] },
  2: { problem: "Order details don't match between sources", ideas: [
    "Trust the most recent source (usually the shop platform order), then correct the other one.",
    "Weigh the packed parcel: a wrong weight changes the price and which couriers can take it.",
    "If the address differs, confirm it with the customer before booking.",
  ] },
  3: { problem: "The shipping price has expired", ideas: [
    "Get a fresh price now: prices can change daily.",
    "If the new price is much higher, compare other couriers before booking.",
    "Book soon after refreshing so the new price doesn't expire again.",
  ] },
  4: { problem: "The shipping charges don't add up", ideas: [
    "Ask the courier to send an itemised quote showing each fee.",
    "Check for extra fees such as remote-area, fuel or oversize charges.",
    "Don't book on this quote until the total matches the listed charges.",
  ] },
  5: { problem: "No courier chosen yet", ideas: [
    "Pick the cheapest courier that still arrives before the promised date.",
    "If the customer paid for fast delivery, choose a faster service even if it costs more.",
    "Save one or two favourite couriers so this step is quicker next time.",
  ] },
  6: { problem: "This courier can't take this parcel", ideas: [
    "Switch to a courier that accepts this parcel's size, weight or item type.",
    "Repack into a smaller box if the parcel is only slightly over the limit.",
    "Split the order into two parcels if one is too heavy.",
  ] },
  7: { problem: "The order will arrive later than promised", ideas: [
    "Switch to a faster courier if the extra cost still leaves you a profit.",
    "Message the customer now with a new date: an early warning keeps them happier than a surprise delay.",
    "Offer a small voucher or free gift if you must keep the slower courier.",
  ] },
  8: { problem: "This order earns less than your target", ideas: [
    "Try a cheaper courier that still arrives on time.",
    "Charge a shipping fee, or raise the free-shipping minimum for future orders.",
    "If the item is sold below cost, review its selling price or stop the promotion.",
  ] },
  9: { problem: "Shipping costs more than your budget", ideas: [
    "Choose a cheaper courier that still meets the delivery date.",
    "Approve the extra cost once if this customer or order is important.",
    "Review your shipping budget if this keeps happening for the same area.",
  ] },
  10: { problem: "Some costs are missing, so profit is unknown", ideas: [
    "Enter the product cost and any packaging cost for this order.",
    "Add platform fees (marketplace commission, payment fees) if you know them.",
    "Save these costs on the product so future orders fill them in automatically.",
  ] },
  11: { problem: "Ready to ship", ideas: [
    "Book now so the courier can collect the parcel on time.",
    "Print the label and pack the parcel before the pickup window.",
    "Send the customer the tracking number once it's booked.",
  ] },
  12: { problem: "Waiting for the courier to confirm the booking", ideas: [
    "Check again in a few minutes before doing anything else.",
    "Don't book a second time: you may be charged twice.",
    "If there's still no confirmation after a few hours, call the courier with the booking reference.",
  ] },
  13: { problem: "The courier missed the pickup", ideas: [
    "Ask the courier for a new pickup time today.",
    "Drop the parcel off at the courier's nearest counter yourself.",
    "Tell the customer if this pushes the delivery date back.",
  ] },
  14: { problem: "The parcel is delayed or tracking stopped", ideas: [
    "Ask the courier for an updated delivery date.",
    "Send the customer a short update with the tracking link.",
    "If there's no scan for several days, ask the courier to trace the parcel.",
  ] },
  15: { problem: "Delivery failed or there is an address problem", ideas: [
    "Confirm the address and a good delivery time with the customer.",
    "Ask the courier to try again, or let the customer collect from a pickup point.",
    "After repeated failures, arrange a return instead of more attempts.",
  ] },
  16: { problem: "The parcel is missing or damaged", ideas: [
    "Ask the customer for photos of the damage and the packaging.",
    "Open a trace or damage claim with the courier as soon as possible.",
    "Send a replacement or refund first if keeping the customer matters more than the claim.",
  ] },
  17: { problem: "The parcel is being returned", ideas: [
    "Ask the customer why the delivery was refused and whether they still want it.",
    "Offer to resend once the address or timing is confirmed.",
    "Check the item when it comes back before restocking or refunding.",
  ] },
  18: { problem: "Unexpected charge or conflicting tracking", ideas: [
    "Compare the invoice with the quote you booked on and dispute the difference.",
    "Ask the courier to confirm the parcel's real status.",
    "Keep screenshots of the quote and tracking as evidence.",
  ] },
};
