import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ cookies: new Map<string, string>(), audit: vi.fn(), smeAction: vi.fn() }));

vi.mock("next/headers", () => ({ cookies: async () => ({
  get: (name: string) => fixture.cookies.has(name) ? { value: fixture.cookies.get(name) } : undefined,
  set: (name: string, value: string, options?: { maxAge?: number }) => {
    if (options?.maxAge === 0 || !value) fixture.cookies.delete(name);
    else fixture.cookies.set(name, value);
  },
}) }));

type Order = { orderNumber: string; trackingEvents: unknown[]; customerDraft: string; updatedAt: Date; communication: Record<string, unknown> };
const order: Order = { orderNumber: "TEST-1", trackingEvents: [], customerDraft: "", updatedAt: new Date(), communication: {} };
const touch = () => { order.updatedAt = new Date(order.updatedAt.getTime() + 1); };

// No Gmail tables: the mock database only has the tables LogiWise already had.
vi.mock("../lib/db", () => {
  const db = {
    smeOrder: {
      findFirst: async () => ({ ...order }),
      findUnique: async () => ({ communication: order.communication }),
      update: async ({ data }: { data: { communication: Record<string, unknown>; customerDraft?: string } }) => {
        order.communication = data.communication;
        if (data.customerDraft !== undefined) order.customerDraft = data.customerDraft;
        touch();
      },
      updateMany: async ({ where, data }: { where: { updatedAt: Date }; data: { communication: Record<string, unknown> } }) => {
        if (where.updatedAt.getTime() !== order.updatedAt.getTime()) return { count: 0 };
        order.communication = data.communication;
        touch();
        return { count: 1 };
      },
    },
    smeAction: { create: fixture.smeAction },
    approvalRecord: { create: vi.fn() },
    auditEvent: { create: fixture.audit },
    $transaction: async (operation: (transaction: unknown) => unknown) => operation(db),
  };
  return { db };
});

import { POST as communication } from "../app/api/communications/route";
import { GET as callback } from "../app/api/auth/callback/google/route";
import { DELETE as signOut, GET as status, POST as signIn } from "../app/api/gmail/connection/route";

const origin = "https://dwq7sfd64fy2i.cloudfront.net";
const demoReceiver = "demo-receiver@example.edu";
const provider = vi.fn();
const sessionCookie = "__Host-logiwise-gmail-session";
const request = (path: string, body: object, requestOrigin = origin) => new Request(`${origin}${path}`, {
  method: "POST", body: JSON.stringify(body), headers: { Origin: requestOrigin, "Content-Type": "application/json" },
});
const draftRequest = (action: object, workspace = "SME", requestOrigin = origin) =>
  communication(request("/api/communications", { workspace, id: "test-order", ...action }, requestOrigin));
const approve = () => draftRequest({ operation: "APPROVE", approved: true });
const send = (fingerprint = String(order.communication.approvedFingerprint)) => draftRequest({ operation: "SEND_GMAIL", fingerprint });
const gmailSends = () => provider.mock.calls.filter(([url]) => String(url).endsWith("/messages/send"));
const sentMime = (index = 0) => Buffer.from(JSON.parse(String(gmailSends()[index][1].body)).raw, "base64url").toString("utf8");

async function startSignIn(workspace = "SME") {
  const reply = await signIn(request("/api/gmail/connection", { workspace, returnTo: "/?role=sme&order=test-order" }));
  expect(reply.status).toBe(200);
  return new URL((await reply.json()).url);
}
const complete = (state: string) => callback(new Request(`${origin}/api/auth/callback/google?code=test-code&state=${state}`));
async function signInMailbox(workspace = "SME") {
  const google = await startSignIn(workspace);
  const reply = await complete(google.searchParams.get("state")!);
  expect(reply.headers.get("location")).toBe(`${origin}/?role=sme&order=test-order&gmail=connected`);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T09:00:00.000Z"));
  vi.stubEnv("GOOGLE_GMAIL_CLIENT_ID", "test-client");
  vi.stubEnv("GOOGLE_GMAIL_CLIENT_SECRET", "test-secret");
  vi.stubEnv("GOOGLE_GMAIL_APP_ORIGIN", origin);
  vi.stubEnv("GOOGLE_GMAIL_ENCRYPTION_KEY", "ab".repeat(32));
  vi.stubEnv("GOOGLE_GMAIL_SME_SENDERS", "sender@gmail.com");
  vi.stubEnv("GOOGLE_GMAIL_LOGISTICS_SENDERS", "");
  vi.stubEnv("GOOGLE_GMAIL_DEMO_RECIPIENT", demoReceiver);
  fixture.cookies.clear();
  fixture.audit.mockClear();
  fixture.smeAction.mockClear();
  order.customerDraft = "An approved update.";
  order.updatedAt = new Date("2026-12-15T08:00:00.000Z");
  order.communication = { email: "customer@example.com", subject: "Shipping update", phone: null,
    verifiedAt: "2026-12-15T00:00:00.000Z", approvedFingerprint: null, lastOpened: null };
  let tokens = 0;
  provider.mockReset();
  provider.mockImplementation(async (input: string, init?: { body?: URLSearchParams }) => {
    if (input === "https://oauth2.googleapis.com/token") {
      const refresh = init?.body?.get("grant_type") === "refresh_token";
      tokens++;
      return Response.json({ access_token: refresh ? `renewed-token-${tokens}` : "first-token", expires_in: 3599, scope: "https://mail.google.com/",
        token_type: "Bearer", ...(refresh ? {} : { refresh_token: "renewal-token" }) });
    }
    if (input.endsWith("/profile?fields=emailAddress")) return Response.json({ emailAddress: "Sender@gmail.com" });
    if (input.endsWith("/messages/send")) return Response.json({ id: "gmail-message-1" });
    throw new Error("Unexpected provider request");
  });
  vi.stubGlobal("fetch", provider);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("optional Gmail sign-in", () => {
  it("uses VeriCargo's exact scope, rejects a wrong or reused OAuth state and keeps the session in an encrypted cookie", async () => {
    const google = await startSignIn();
    expect(google.searchParams.get("scope")).toBe("https://mail.google.com/");
    expect(google.searchParams.get("redirect_uri")).toBe(`${origin}/api/auth/callback/google`);
    expect(google.searchParams.get("code_challenge_method")).toBe("S256");
    expect(google.searchParams.get("access_type")).toBe("offline");
    expect((await complete("wrong-state")).status).toBe(400);
    expect(provider).not.toHaveBeenCalled();
    const state = google.searchParams.get("state")!;
    expect((await complete(state)).headers.get("location")).toContain("gmail=connected");
    expect((await complete(state)).status).toBe(400);
    expect(await (await status()).json()).toEqual({ available: true, account: "sender@gmail.com", workspace: "SME",
      expiresAt: "2026-12-15T17:00:00.000Z", demoRecipient: demoReceiver });
    const cookie = fixture.cookies.get(sessionCookie)!;
    expect(cookie).toBeTruthy();
    expect(Buffer.from(cookie, "base64url").toString("latin1")).not.toMatch(/first-token|renewal-token|sender@gmail/);
  });

  it("signs in the same mailbox from either choice, refuses mailboxes that are not listed and signs out", async () => {
    await signInMailbox("LOGISTICS");
    expect((await (await status()).json()).account).toBe("sender@gmail.com");
    expect((await signOut(new Request(`${origin}/api/gmail/connection`, { method: "DELETE", headers: { Origin: origin } }))).status).toBe(200);
    expect((await (await status()).json()).account).toBeNull();
    provider.mockImplementationOnce(async () => Response.json({ access_token: "t", expires_in: 3599, scope: "https://mail.google.com/", token_type: "Bearer" }))
      .mockImplementationOnce(async () => Response.json({ emailAddress: "stranger@gmail.com" }));
    const google = await startSignIn();
    expect((await complete(google.searchParams.get("state")!)).headers.get("location")).toContain("gmail=account-unavailable");
    expect(fixture.cookies.has(sessionCookie)).toBe(false);
  });

  it("is hidden when Gmail is not set up, without affecting anything else", async () => {
    vi.stubEnv("GOOGLE_GMAIL_CLIENT_SECRET", "");
    expect(await (await status()).json()).toMatchObject({ available: false, account: null });
    expect((await approve()).status).toBe(200);
  });
});

describe("sending an approved draft", () => {
  it("approves without signing in, sends once to the demo receiver and records the result", async () => {
    expect((await send("0".repeat(64))).status).toBe(401);
    expect((await approve()).status).toBe(200);
    await signInMailbox();
    expect((await draftRequest({ operation: "SEND_GMAIL", fingerprint: String(order.communication.approvedFingerprint) }, "SME", "https://example.com")).status).toBe(403);
    expect((await send("0".repeat(64))).status).toBe(409);
    const fingerprint = String(order.communication.approvedFingerprint);
    order.customerDraft = "Changed in another tab.";
    expect((await send(fingerprint)).status).toBe(409);
    expect(gmailSends()).toHaveLength(0);
    order.customerDraft = "An approved update.";

    const first = await send(fingerprint);
    expect(await first.json()).toMatchObject({ state: "API_ACCEPTED", details: { gmailSend: { state: "API_ACCEPTED", to: demoReceiver, messageId: "gmail-message-1" } } });
    expect(await (await send(fingerprint)).json()).toMatchObject({ state: "API_ACCEPTED" });
    expect(gmailSends()).toHaveLength(1);
    expect(gmailSends()[0][1].headers.Authorization).toBe("Bearer first-token");
    expect(sentMime()).toContain(`From: sender@gmail.com\r\nTo: ${demoReceiver}\r\n`);
    expect(sentMime()).not.toContain("customer@example.com");
    expect(sentMime()).toContain(Buffer.from(order.customerDraft).toString("base64"));
    expect(fixture.audit).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "SEND_GMAIL", outcome: "API_ACCEPTED", newState: expect.stringContaining(demoReceiver) }) });
    expect(fixture.smeAction).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "SEND_GMAIL", actor: "Gmail: sender@gmail.com" }) });
  });

  it("never resends after an unconfirmed Gmail reply, but allows a retry after a clear rejection", async () => {
    await approve();
    await signInMailbox();
    provider.mockImplementationOnce(async () => new Response("", { status: 400 }));
    expect((await send()).status).toBe(502);
    provider.mockRejectedValueOnce(new Error("Timed out"));
    expect((await send()).status).toBe(502);
    expect((await send()).status).toBe(409);
    expect(gmailSends()).toHaveLength(2);
  });

  it("renews Google's 1-hour access token silently and ends the sign-in after 8 hours", async () => {
    await approve();
    await signInMailbox();
    vi.setSystemTime(new Date("2026-12-15T12:00:00.000Z"));
    expect((await send()).status).toBe(200);
    expect(gmailSends()[0][1].headers.Authorization).toMatch(/^Bearer renewed-token-/);
    vi.setSystemTime(new Date("2026-12-15T17:00:01.000Z"));
    expect((await (await status()).json()).account).toBeNull();
    expect((await send()).status).toBe(401);
  });

  it("only sends from a mailbox listed for the workspace and only when a demo receiver is set", async () => {
    await approve();
    await signInMailbox();
    expect((await draftRequest({ operation: "SEND_GMAIL", fingerprint: "0".repeat(64) }, "LOGISTICS")).status).toBe(403);
    vi.stubEnv("GOOGLE_GMAIL_DEMO_RECIPIENT", "");
    expect((await send()).status).toBe(503);
    expect(gmailSends()).toHaveLength(0);
  });
});
