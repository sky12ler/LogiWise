import { NextResponse } from "next/server";
import { connectGmailAccount, gmailConfig, gmailReturnTo, takeGmailOAuthState } from "@/lib/gmail-connection";

export async function GET(request: Request) {
  const config = gmailConfig();
  if (!config) return new Response("Gmail sign-in is not set up on this deployment.", { status: 503, headers: { "Cache-Control": "no-store" } });
  const query = new URL(request.url).searchParams;
  const pending = await takeGmailOAuthState(config, query.get("state"));
  if (!pending) return new Response("This sign-in expired. Return to LogiWise and sign in again.", { status: 400, headers: { "Cache-Control": "no-store" } });

  const returnUrl = new URL(gmailReturnTo(config, pending.returnTo), config.origin);
  const code = query.get("code");
  let status = query.has("error") ? "cancelled" : "connection-failed";
  if (code && !query.has("error")) {
    try {
      status = await connectGmailAccount(config, pending, code);
    } catch {
      console.error("LogiWise could not complete Gmail sign-in.");
    }
  }
  returnUrl.searchParams.set("gmail", status);
  return NextResponse.redirect(returnUrl, { status: 303, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
