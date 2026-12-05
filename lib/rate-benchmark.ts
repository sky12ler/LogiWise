import type { ShippingQuote } from "./shipping-readiness";

type ParcelLane = { origin: string | null; destination: string | null; weightKg: number | null; lengthCm: number | null; widthCm: number | null; heightCm: number | null };
const comparables = [
  { id: "BM-IPO-SA-1", cost: 900, source: "Synthetic Parcel Co rate sample" },
  { id: "BM-IPO-SA-2", cost: 1050, source: "Synthetic SendNow rate sample" },
  { id: "BM-IPO-SA-3", cost: 1200, source: "Synthetic RoadMail rate sample" },
];

export function rateBenchmark(order: ParcelLane & { source: string }, quote: ShippingQuote | null, eligible: boolean, now: Date) {
  const lane = order.origin?.toLowerCase() === "ipoh" && order.destination?.toLowerCase() === "shah alam";
  const parcel = order.weightKg === 2 && order.lengthCm === 30 && order.widthCm === 20 && order.heightCm === 15;
  const matching = eligible && quote && ["BUSINESS_DEMO", "SAMPLE", "TRADEOFF_DEMO", "LIFECYCLE_DEMO"].includes(order.source)
    && lane && parcel && quote.service === "Standard" && quote.minDays === 2 && quote.maxDays === 4
    && Date.parse(quote.expiresAt) > now.getTime();
  if (!matching) return null;
  const samples = comparables.map((sample) => ({ ...sample, observedAt: quote.retrievedAt }));
  const quoted = Math.round(quote.total * 100);
  const median = samples[1].cost;
  return { quoted, lowest: samples[0].cost, median, highest: samples[2].cost, count: samples.length,
    difference: quoted - median, percent: (quoted - median) / median * 100,
    scope: "Ipoh → Shah Alam · 2 kg · 30 × 20 × 15 cm · standard · 2–4 days · MYR including all stated fees and demo tax treatment", samples };
}
