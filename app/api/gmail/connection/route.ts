import { z } from "zod";
import { disconnectGmail, getGmailSession, gmailAvailable, gmailConfig, gmailDemoRecipient, gmailSameOrigin, gmailWorkspace, startGmailConnection } from "@/lib/gmail-connection";

const connectionRequest = z.object({ workspace: gmailWorkspace, returnTo: z.string().max(2048) });
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

/** Sign-in status for the header button and the draft panel. Never returns tokens. */
export async function GET() {
  const config = gmailConfig();
  if (!gmailAvailable(config)) return reply({ available: false, account: null, workspace: null, expiresAt: null, demoRecipient: null });
  const session = await getGmailSession(config);
  return reply({ available: true, account: session?.email ?? null, workspace: session?.workspace ?? null,
    expiresAt: session ? new Date(session.expires).toISOString() : null, demoRecipient: gmailDemoRecipient() });
}

export async function POST(request: Request) {
  const config = gmailConfig();
  if (!gmailAvailable(config)) return reply({ error: "Gmail sign-in is not set up on this deployment." }, 503);
  if (!gmailSameOrigin(request, config)) return reply({ error: "Start the sign-in from LogiWise." }, 403);
  const input = connectionRequest.safeParse(await request.json().catch(() => null));
  if (!input.success) return reply({ error: "Choose to sign in as SME or Logistics." }, 400);
  return reply({ url: await startGmailConnection(config, input.data.workspace, input.data.returnTo) });
}

export async function DELETE(request: Request) {
  const config = gmailConfig();
  if (!config || !gmailSameOrigin(request, config)) return reply({ error: "Sign out from LogiWise." }, 403);
  await disconnectGmail(config);
  return reply({ account: null });
}
