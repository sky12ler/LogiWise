import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ cookies: new Map<string, string>(), audit: vi.fn(), smeAction: vi.fn(), incidentAction: vi.fn() }));

vi.mock("next/headers", () => ({ cookies: async () => ({
  get: (name: string) => fixture.cookies.has(name) ? { value: fixture.cookies.get(name) } : undefined,
  set: (name: string, value: string, options?: { maxAge?: number }) => {
    if (options?.maxAge === 0 || !value) fixture.cookies.delete(name);
    else fixture.cookies.set(name, value);
  },
}) }));

type Row = { communication: Record<string, unknown> | null; updatedAt: Date };
const order: Row & { orderNumber: string; trackingEvents: unknown[]; customerDraft: string } = { orderNumber: "TEST-1", trackingEvents: [], customerDraft: "", communication: null, updatedAt: new Date() };
const draft: Row & { id: string; message: string } = { id: "draft-1", message: "", communication: null, updatedAt: new Date() };
const incident = { incidentNumber: "LOG-01", status: "IN_PROGRESS", category: "DELAY", trackingId: "SH-101", description: "Late", shipmentStatus: "HELD" };
const touch = (row: Row) => { row.updatedAt = new Date(row.updatedAt.getTime() + 1); };

// No Gmail tables: the mock database only has the tables LogiWise already had.
vi.mock("../lib/db", () => {
  const db = {
    smeOrder: {
      findFirst: async () => ({ ...order }),
      findUnique: async () => ({ communication: order.communication }),
      update: async ({ data }: { data: { communication: Record<string, unknown> } }) => { order.communication = data.communication; touch(order); },
      updateMany: async ({ where, data }: { where: { updatedAt: Date }; data: { communication: Record<string, unknown>; customerDraft: string } }) => {
        if (where.updatedAt.getTime() !== order.updatedAt.getTime()) return { count: 0 };
        order.communication = data.communication; order.customerDraft = data.customerDraft; touch(order);
        return { count: 1 };
      },
    },
    incident: { findFirst: async () => ({ ...incident, communications: [{ ...draft }] }) },
    customerCommunicationDraft: {
      findUnique: async () => ({ communication: draft.communication }),
      update: async ({ data }: { data: { communication: Record<string, unknown> } }) => { draft.communication = data.communication; touch(draft); },
      updateMany: async ({ where, data }: { where: { updatedAt: Date }; data: { communication: Record<string, unknown>; message: string } }) => {
        if (where.updatedAt.getTime() !== draft.updatedAt.getTime()) return { count: 0 };
        draft.communication = data.communication; draft.message = data.message; touch(draft);
        return { count: 1 };
      },
    },
    smeAction: { create: fixture.smeAction },
    incidentAction: { create: fixture.incidentAction },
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
const fields = { subject: "Shipping update", email: "", phone: "", message: "Dear customer,\n\nAn update.", verified: false };
const request = (path: string, body: object, requestOrigin = origin) => new Request(`${origin}${path}`, {
  method: "POST", body: JSON.stringify(body), headers: { Origin: requestOrigin, "Content-Type": "application/json" },
});
const draftRequest = (operation: string, changes: object = {}, workspace = "SME", requestOrigin = origin) =>
  communication(request("/api/communications", { workspace, id: "test-record", operation, ...fields, ...changes }, requestOrigin));
const send = (changes: object = {}, workspace = "SME") => draftRequest("SEND_GMAIL", changes, workspace);
const gmailSends = () => provider.mock.calls.filter(([url]) => String(url).endsWith("/messages/send"));
const sentTo = (index: number) => /\r\nTo: ([^\r]+)\r\n/.exec(Buffer.from(JSON.parse(String(gmailSends()[index][1].body)).raw, "base64url").toString("utf8"))?.[1];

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
  vi.stubEnv("GOOGLE_GMAIL_LOGISTICS_SENDERS", "sender@gmail.com");
  vi.stubEnv("GOOGLE_GMAIL_DEMO_RECIPIENT", demoReceiver);
  fixture.cookies.clear();
  for (const mock of [fixture.audit, fixture.smeAction, fixture.incidentAction]) mock.mockClear();
  Object.assign(order, { customerDraft: "Old draft", communication: null, updatedAt: new Date("2026-12-15T08:00:00.000Z") });
  Object.assign(draft, { message: "Old draft", communication: null, updatedAt: new Date("2026-12-15T08:00:00.000Z") });
  incident.status = "IN_PROGRESS";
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
    if (input.endsWith("/messages/send")) return Response.json({ id: `gmail-message-${gmailSends().length}` });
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

  it("is hidden when Gmail is not set up, while Save & approve still works", async () => {
    vi.stubEnv("GOOGLE_GMAIL_CLIENT_SECRET", "");
    expect(await (await status()).json()).toMatchObject({ available: false, account: null });
    expect((await draftRequest("SAVE_APPROVE")).status).toBe(200);
    expect((await send()).status).toBe(503);
  });
});

describe("customer draft buttons", () => {
  it("saves and approves in one click without signing in or ticking the check", async () => {
    const reply = await draftRequest("SAVE_APPROVE");
    expect(reply.status).toBe(200);
    const body = await reply.json();
    expect(body.message).toBe(fields.message);
    expect(body.details.approvedFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(order.customerDraft).toBe(fields.message);
    expect(fixture.smeAction).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "APPROVE_COMMUNICATION" }) });
    expect(gmailSends()).toHaveLength(0);
  });

  it("explains what is missing instead of failing silently", async () => {
    expect(await (await draftRequest("SAVE_APPROVE", { message: "  " })).json()).toMatchObject({ error: "Write or generate a message first." });
    expect(await (await draftRequest("SAVE_APPROVE", { email: "not-an-email" })).json()).toMatchObject({ error: "Enter a valid email address." });
    expect(await (await draftRequest("OPEN_WHATSAPP", { phone: "+60123456789" })).json()).toMatchObject({ error: expect.stringContaining("I checked the destination") });
    const whatsapp = await (await draftRequest("OPEN_WHATSAPP", { phone: "+60123456789", verified: true })).json();
    expect(new URL(whatsapp.url).pathname).toBe("/60123456789");
    expect(whatsapp.details.lastOpened.channel).toBe("WHATSAPP");
  });

  it("SME Send email saves, approves and sends in one click: blank goes to the demo receiver, a filled-in address receives it", async () => {
    expect((await send()).status).toBe(401);
    await signInMailbox();
    expect((await draftRequest("SEND_GMAIL", {}, "SME", "https://example.com")).status).toBe(403);
    const first = await (await send()).json();
    expect(first).toMatchObject({ state: "API_ACCEPTED", to: demoReceiver, details: { gmailSend: { state: "API_ACCEPTED", to: demoReceiver } } });
    expect(first.details.approvedFingerprint).toBeTruthy();
    expect(first.details.gmailSend.approval).toBe(first.details.approvedFingerprint);
    expect(order.customerDraft).toBe(fields.message);
    expect((await send({ email: "Shopper@Example.com" })).status).toBe(200);
    expect([sentTo(0), sentTo(1)]).toEqual([demoReceiver, "shopper@example.com"]);
    expect(gmailSends()[0][1].headers.Authorization).toBe("Bearer first-token");
    expect(fixture.audit).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "SEND_GMAIL", outcome: "API_ACCEPTED", newState: expect.stringContaining(demoReceiver) }) });
    expect(fixture.smeAction).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "SEND_GMAIL", actor: "Gmail: sender@gmail.com" }) });
  });

  it("asks before sending the exact same email again, and sends a changed email straight away", async () => {
    await signInMailbox();
    expect((await send()).status).toBe(200);
    const again = await send();
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ code: "ALREADY_SENT", to: demoReceiver, confirmed: true, sentAt: expect.any(String) });
    expect(gmailSends()).toHaveLength(1);
    expect((await send({ resend: true })).status).toBe(200);
    expect((await send({ message: "Dear customer,\n\nA newer update." })).status).toBe(200);
    expect(gmailSends()).toHaveLength(3);
  });

  it("asks before resending after an unconfirmed Gmail reply, but retries a clear rejection without asking", async () => {
    await signInMailbox();
    provider.mockImplementationOnce(async () => new Response("", { status: 400 }));
    expect((await send()).status).toBe(502);
    provider.mockRejectedValueOnce(new Error("Timed out"));
    expect((await send()).status).toBe(502);
    expect(await (await send()).json()).toMatchObject({ code: "ALREADY_SENT", confirmed: false });
    expect(gmailSends()).toHaveLength(2);
  });

  it("Logistics always sends to the demo receiver, whatever the email box holds", async () => {
    await signInMailbox();
    expect(await (await send({ email: "customer@example.com" }, "LOGISTICS")).json()).toMatchObject({ state: "API_ACCEPTED", to: demoReceiver });
    expect(sentTo(0)).toBe(demoReceiver);
    expect(draft.message).toBe(fields.message);
    expect(fixture.incidentAction).toHaveBeenCalledWith({ data: expect.objectContaining({ actionType: "SAVE_COMMUNICATION" }) });
    expect(fixture.incidentAction).toHaveBeenCalledWith({ data: expect.objectContaining({ actionType: "SEND_GMAIL" }) });
    incident.status = "RESOLVED";
    expect((await send({}, "LOGISTICS")).status).toBe(409);
  });

  it("only sends from a mailbox listed for the workspace, and needs a receiver", async () => {
    await signInMailbox();
    vi.stubEnv("GOOGLE_GMAIL_LOGISTICS_SENDERS", "");
    expect((await send({}, "LOGISTICS")).status).toBe(403);
    vi.stubEnv("GOOGLE_GMAIL_LOGISTICS_SENDERS", "sender@gmail.com");
    vi.stubEnv("GOOGLE_GMAIL_DEMO_RECIPIENT", "");
    expect((await send({}, "LOGISTICS")).status).toBe(503);
    expect((await send()).status).toBe(503);
    expect((await send({ email: "shopper@example.com" })).status).toBe(200);
    expect(gmailSends()).toHaveLength(1);
  });

  it("renews Google's 1-hour access token silently and ends the sign-in after 8 hours", async () => {
    await signInMailbox();
    vi.setSystemTime(new Date("2026-12-15T12:00:00.000Z"));
    expect((await send()).status).toBe(200);
    expect(gmailSends()[0][1].headers.Authorization).toMatch(/^Bearer renewed-token-/);
    vi.setSystemTime(new Date("2026-12-15T17:00:01.000Z"));
    expect((await (await status()).json()).account).toBeNull();
    expect((await send({ message: "Another" })).status).toBe(401);
  });
});
