/**
 * In-memory limit on AI calls per client, to protect the Bedrock budget.
 * It is per server process: with several instances, each keeps its own count.
 */
const windows = new Map<string, number[]>();

export const aiLimit = { requests: 10, windowMs: 60_000 };
/** Quotation uploads per visitor, AI-read or not: each can cost a Bedrock call or a PDF parse. */
export const uploadLimit = { requests: 6, windowMs: 60_000 };

/**
 * The visitor's address. Behind CloudFront this is CloudFront-Viewer-Address ("ip:port"), which CloudFront sets itself;
 * the server only accepts traffic from CloudFront, so a visitor cannot fake it. X-Forwarded-For is a fallback for local use.
 */
export function clientKey(request: Request) {
  const viewer = request.headers.get("cloudfront-viewer-address")?.trim();
  if (viewer) return viewer.replace(/^\[(.+)\]:\d+$/, "$1").replace(/^([^:]+):\d+$/, "$1");
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
}

/** Returns the seconds to wait when the limit is reached, otherwise 0 and records the call. */
export function takeAiSlot(key: string, now = Date.now(), limit: { requests: number; windowMs: number } = aiLimit) {
  const recent = (windows.get(key) ?? []).filter((time) => now - time < limit.windowMs);
  if (recent.length >= limit.requests) {
    windows.set(key, recent);
    return Math.ceil((limit.windowMs - (now - recent[0])) / 1000);
  }
  recent.push(now);
  windows.set(key, recent);
  if (windows.size > 5000) windows.clear();
  return 0;
}

export function rateLimited(retryAfter: number) {
  return Response.json({ error: `Too many AI requests. Try again in ${retryAfter} seconds.` }, { status: 429, headers: { "Retry-After": String(retryAfter) } });
}
