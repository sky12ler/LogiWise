import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

/**
 * On the Lambda hosting, CloudFront adds a secret x-origin-verify header to every request it sends
 * to API Gateway. Requests that skip CloudFront (and its WAF) by calling the API Gateway address
 * directly don't have it and are refused. The check only runs when ORIGIN_VERIFY_SECRET is set,
 * so local development, EC2 and the tests are unaffected.
 */
const digest = (value: string) => createHash("sha256").update(value).digest();

export function originVerified(expected: string | undefined, received: string | null) {
  if (!expected) return true;
  if (!received) return false;
  // Comparing fixed-length hashes keeps the comparison constant-time whatever the header length.
  return timingSafeEqual(digest(expected), digest(received));
}

// Build files are public. The image optimizer also reads them with an internal request that has no CloudFront header.
export const config = { matcher: ["/((?!_next/static/).*)"] };

export function proxy(request: NextRequest) {
  if (!originVerified(process.env.ORIGIN_VERIFY_SECRET?.trim() || undefined, request.headers.get("x-origin-verify"))) {
    return new NextResponse("Forbidden", { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.next();
}
