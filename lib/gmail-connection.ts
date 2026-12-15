import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";

// The existing VeriCargo client requests this exact Gmail scope. Do not change it here.
const gmailScope = "https://mail.google.com/";
const gmailApi = "https://gmail.googleapis.com/gmail/v1/users/me";
const tokenEndpoint = "https://oauth2.googleapis.com/token";
const stateLifetime = 600;
/** How long a Gmail sign-in lasts. Google access tokens last 1 hour, so the session renews them silently. */
export const gmailSessionHours = 8;
const sessionLifetime = gmailSessionHours * 3600;
export const gmailWorkspace = z.enum(["SME", "LOGISTICS"]);
export type GmailWorkspace = z.infer<typeof gmailWorkspace>;

const emailAddress = z.email().max(254);
const oauthState = z.object({ state: z.string(), verifier: z.string(), workspace: gmailWorkspace, returnTo: z.string(), expires: z.number() });
const tokenResponse = z.object({ access_token: z.string().min(1), expires_in: z.number().int().positive(), scope: z.string(), token_type: z.string(),
  refresh_token: z.string().min(1).optional() });
const refreshResponse = z.object({ access_token: z.string().min(1), expires_in: z.number().int().positive(), token_type: z.string() });
const gmailProfile = z.object({ emailAddress });
const gmailMessage = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/) });
const sessionData = z.object({
  email: emailAddress, workspace: gmailWorkspace, accessToken: z.string().min(1), accessExpires: z.number(),
  refreshToken: z.string().min(1).nullable(), expires: z.number(),
});
export type GmailSession = z.infer<typeof sessionData>;

export function gmailConfig() {
  const clientId = process.env.GOOGLE_GMAIL_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_GMAIL_CLIENT_SECRET?.trim();
  const encodedKey = process.env.GOOGLE_GMAIL_ENCRYPTION_KEY?.trim() || "";
  const key = /^[\da-f]{64}$/i.test(encodedKey) ? Buffer.from(encodedKey, "hex") : null;
  const origin = URL.parse(process.env.GOOGLE_GMAIL_APP_ORIGIN?.trim() || "");
  const local = origin?.hostname === "localhost" || origin?.hostname === "127.0.0.1";
  if (!clientId || !clientSecret || !key || !origin || origin.pathname !== "/" || origin.search || origin.hash || origin.username || origin.password
    || origin.protocol !== "https:" && !(local && origin.protocol === "http:" && process.env.NODE_ENV !== "production")) return null;
  return { clientId, clientSecret, key, origin: origin.origin, secure: origin.protocol === "https:", redirectUri: `${origin.origin}/api/auth/callback/google` };
}

type GmailConfig = NonNullable<ReturnType<typeof gmailConfig>>;

const emailList = (value: string | undefined) => (value || "").toLowerCase().split(/[\s,]+/).filter((email) => emailAddress.safeParse(email).success);

export function gmailAllowedSenders(workspace: GmailWorkspace) {
  return emailList(workspace === "SME" ? process.env.GOOGLE_GMAIL_SME_SENDERS : process.env.GOOGLE_GMAIL_LOGISTICS_SENDERS);
}

/** A mailbox may sign in if either workspace lists it. Sending still checks the workspace the draft belongs to. */
export function gmailSenderAllowed(email: string) {
  return gmailAllowedSenders("SME").includes(email) || gmailAllowedSenders("LOGISTICS").includes(email);
}

export function gmailAvailable(config: GmailConfig | null): config is GmailConfig {
  return Boolean(config && (gmailAllowedSenders("SME").length || gmailAllowedSenders("LOGISTICS").length));
}

/** Demo safeguard: every Gmail send goes to this one mailbox, whatever address the draft holds. No value, no sending. */
export function gmailDemoRecipient() {
  const value = process.env.GOOGLE_GMAIL_DEMO_RECIPIENT?.trim().toLowerCase() || "";
  return emailAddress.safeParse(value).success ? value : null;
}

export function gmailSameOrigin(request: Request, config: GmailConfig) {
  return request.headers.get("origin") === config.origin;
}

function cookieName(config: GmailConfig, purpose: "state" | "session") {
  return `${config.secure ? "__Host-" : ""}logiwise-gmail-${purpose}`;
}

function cookieOptions(config: GmailConfig, maxAge: number) {
  return { httpOnly: true, sameSite: "lax" as const, secure: config.secure, path: "/", maxAge };
}

const randomKey = () => randomBytes(32).toString("base64url");
const digest = (value: string) => createHash("sha256").update(value).digest("base64url");

function seal(config: GmailConfig, context: string, value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", config.key, iv);
  cipher.setAAD(Buffer.from(context));
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

function unseal(config: GmailConfig, context: string, value: string) {
  const bytes = Buffer.from(value, "base64url");
  if (bytes.length < 29) throw new Error("Invalid Gmail session data.");
  const decipher = createDecipheriv("aes-256-gcm", config.key, bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}

/** Google returns the user to the LogiWise page they started from, never to another site. */
export function gmailReturnTo(config: GmailConfig, candidate: string) {
  const url = URL.parse(candidate, config.origin);
  if (!url || url.origin !== config.origin || url.pathname !== "/") return "/";
  url.searchParams.delete("gmail");
  return `${url.pathname}${url.search}`;
}

export async function startGmailConnection(config: GmailConfig, workspace: GmailWorkspace, returnTo: string) {
  const state = randomKey();
  const verifier = randomKey();
  const pending = { state, verifier, workspace, returnTo: gmailReturnTo(config, returnTo), expires: Date.now() + stateLifetime * 1000 };
  const store = await cookies();
  store.set(cookieName(config, "state"), seal(config, "oauth-state", JSON.stringify(pending)), cookieOptions(config, stateLifetime));
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code", scope: gmailScope,
    state, code_challenge: digest(verifier), code_challenge_method: "S256",
    // Offline access returns a renewal token so the sign-in can last longer than Google's 1-hour access token.
    // It does not change the Gmail permission. Google only issues that token with the consent prompt.
    access_type: "offline", prompt: "consent select_account",
  }).toString();
  return url.toString();
}

export async function takeGmailOAuthState(config: GmailConfig, returnedState: string | null) {
  const store = await cookies();
  const name = cookieName(config, "state");
  const value = store.get(name)?.value;
  if (!value || !returnedState) return null;
  try {
    const pending = oauthState.parse(JSON.parse(unseal(config, "oauth-state", value)));
    if (pending.expires < Date.now() || !timingSafeEqual(Buffer.from(digest(pending.state)), Buffer.from(digest(returnedState)))) return null;
    store.set(name, "", cookieOptions(config, 0));
    return pending;
  } catch {
    return null;
  }
}

async function writeSession(config: GmailConfig, session: GmailSession) {
  const store = await cookies();
  const remaining = Math.floor((session.expires - Date.now()) / 1000);
  store.set(cookieName(config, "session"), seal(config, "gmail-session", JSON.stringify(session)), cookieOptions(config, Math.max(remaining, 0)));
}

export async function connectGmailAccount(config: GmailConfig, pending: z.infer<typeof oauthState>, code: string) {
  const tokenReply = await fetch(tokenEndpoint, {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ code, code_verifier: pending.verifier, client_id: config.clientId, client_secret: config.clientSecret,
      grant_type: "authorization_code", redirect_uri: config.redirectUri }),
  });
  if (!tokenReply.ok) return "connection-failed";
  const token = tokenResponse.parse(await tokenReply.json());
  if (!token.scope.split(/\s+/).includes(gmailScope) || token.token_type.toLowerCase() !== "bearer") return "permission-required";

  const profileReply = await fetch(`${gmailApi}/profile?fields=emailAddress`, {
    headers: { Authorization: `Bearer ${token.access_token}` }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
  });
  if (!profileReply.ok) return "connection-failed";
  const email = gmailProfile.parse(await profileReply.json()).emailAddress.toLowerCase();
  if (!gmailSenderAllowed(email)) return "account-unavailable";

  const now = Date.now();
  await writeSession(config, { email, workspace: pending.workspace, accessToken: token.access_token,
    accessExpires: now + token.expires_in * 1000, refreshToken: token.refresh_token ?? null, expires: now + sessionLifetime * 1000 });
  return "connected";
}

/** The signed-in mailbox from the encrypted cookie, or null when signed out, expired, tampered with or no longer allowed. */
export async function getGmailSession(config: GmailConfig): Promise<GmailSession | null> {
  const store = await cookies();
  const value = store.get(cookieName(config, "session"))?.value;
  if (!value) return null;
  try {
    const session = sessionData.parse(JSON.parse(unseal(config, "gmail-session", value)));
    return session.expires > Date.now() && gmailSenderAllowed(session.email) ? session : null;
  } catch {
    return null;
  }
}

/** A usable access token, renewed with Google when the current one is about to expire. Null means sign in again. */
export async function gmailAccessToken(config: GmailConfig, session: GmailSession) {
  if (session.accessExpires - 60_000 > Date.now()) return session.accessToken;
  if (!session.refreshToken) return null;
  try {
    const reply = await fetch(tokenEndpoint, {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, grant_type: "refresh_token", refresh_token: session.refreshToken }),
    });
    if (!reply.ok) return null;
    const token = refreshResponse.parse(await reply.json());
    if (token.token_type.toLowerCase() !== "bearer") return null;
    await writeSession(config, { ...session, accessToken: token.access_token, accessExpires: Date.now() + token.expires_in * 1000 });
    return token.access_token;
  } catch {
    return null;
  }
}

/**
 * Signs out of LogiWise only. The Google grant is not revoked: LogiWise shares VeriCargo's OAuth client,
 * and revoking would also remove VeriCargo's Gmail access for this mailbox.
 */
export async function disconnectGmail(config: GmailConfig) {
  const store = await cookies();
  store.set(cookieName(config, "session"), "", cookieOptions(config, 0));
}

type GmailSubmission = { state: "API_ACCEPTED"; messageId: string } | { state: "FAILED" | "UNKNOWN"; reconnect?: boolean };

export async function sendGmailMessage(token: string, from: string, to: string, subject: string, message: string): Promise<GmailSubmission> {
  const encode = (value: string) => Buffer.from(value, "utf8").toString("base64");
  const subjectLines = (subject.match(/[\s\S]{1,12}/gu) || [""]).map((part) => `=?UTF-8?B?${encode(part)}?=`);
  const encodedBody = encode(message.replace(/\r\n|\r|\n/g, "\r\n")).match(/.{1,76}/g)?.join("\r\n");
  const mime = [`From: ${from}`, `To: ${to}`, `Subject: ${subjectLines.join("\r\n ")}`, "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", encodedBody, ""].join("\r\n");
  try {
    const response = await fetch(`${gmailApi}/messages/send`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ raw: Buffer.from(mime).toString("base64url") }), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000),
    });
    if ([400, 401, 403, 404, 429].includes(response.status)) return { state: "FAILED", reconnect: response.status === 401 };
    if (!response.ok) return { state: "UNKNOWN" };
    const result = gmailMessage.safeParse(await response.json());
    return result.success ? { state: "API_ACCEPTED", messageId: result.data.id } : { state: "UNKNOWN" };
  } catch {
    return { state: "UNKNOWN" };
  }
}
