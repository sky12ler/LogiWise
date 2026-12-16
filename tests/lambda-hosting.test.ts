import { DeleteObjectCommand, GetObjectCommand, NoSuchKey, PutObjectCommand } from "@aws-sdk/client-s3";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bedrockConfig } from "../lib/ai/bedrock";
import { extractPdf, readQuotationFile } from "../lib/document-extraction";
import { s3Store } from "../lib/evidence-storage";
import { originVerified, proxy } from "../proxy";

afterEach(() => vi.unstubAllEnvs());

describe("evidence files in S3", () => {
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e";

  it("saves under the prefix, private and without overwriting", async () => {
    const send = vi.fn().mockResolvedValue({});
    await s3Store({ send } as never, "bucket", "evidence-test/").save(id, Buffer.from("%PDF-1.4"), "application/pdf");
    const command = send.mock.calls[0][0];
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toMatchObject({ Bucket: "bucket", Key: `evidence-test/${id}`, ContentType: "application/pdf", IfNoneMatch: "*", ServerSideEncryption: "AES256" });
  });

  it("opens a saved file and returns null for a missing one", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const send = vi.fn().mockResolvedValueOnce({ Body: { transformToByteArray: async () => bytes } })
      .mockRejectedValueOnce(new NoSuchKey({ message: "missing", $metadata: {} }));
    const store = s3Store({ send } as never, "bucket", "evidence/");
    expect(await store.open(id)).toEqual(bytes);
    expect(send.mock.calls[0][0]).toBeInstanceOf(GetObjectCommand);
    expect(await store.open(id)).toBeNull();
  });

  it("passes other S3 errors on, so the route answers 404 without a crash", async () => {
    const send = vi.fn().mockRejectedValue(Object.assign(new Error("denied"), { name: "AccessDenied" }));
    await expect(s3Store({ send } as never, "bucket", "evidence/").open(id)).rejects.toThrow("denied");
  });

  it("deletes the file and ignores a delete failure", async () => {
    const send = vi.fn().mockRejectedValue(new Error("offline"));
    await expect(s3Store({ send } as never, "bucket", "evidence/").remove(id)).resolves.toBeUndefined();
    expect(send.mock.calls[0][0]).toBeInstanceOf(DeleteObjectCommand);
  });
});

describe("origin check", () => {
  it("is off when no secret is set", () => {
    expect(originVerified(undefined, null)).toBe(true);
    vi.stubEnv("ORIGIN_VERIFY_SECRET", "");
    expect(proxy(new NextRequest("http://localhost/api/bootstrap")).status).toBe(200);
  });

  it("refuses a missing or wrong header and accepts the right one", () => {
    vi.stubEnv("ORIGIN_VERIFY_SECRET", "s3cret-value");
    expect(proxy(new NextRequest("http://localhost/")).status).toBe(403);
    expect(proxy(new NextRequest("http://localhost/", { headers: { "x-origin-verify": "s3cret-valuX" } })).status).toBe(403);
    expect(proxy(new NextRequest("http://localhost/", { headers: { "x-origin-verify": "s3cret-value-longer" } })).status).toBe(403);
    expect(proxy(new NextRequest("http://localhost/", { headers: { "x-origin-verify": "s3cret-value" } })).status).toBe(200);
  });
});

describe("Lambda limits", () => {
  it("rejects files over 4 MB with a clear message", async () => {
    const big = new Uint8Array(4 * 1024 * 1024 + 1); big.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
    expect(await readQuotationFile(new File([big], "q.pdf"))).toMatchObject({ error: expect.stringContaining("4 MB or smaller") });
    expect(await extractPdf(new File([big], "q.pdf", { type: "application/pdf" }))).toMatchObject({ error: expect.stringContaining("4 MB or smaller") });
  });

  it("uses BEDROCK_REGION before the Lambda's own AWS_REGION", () => {
    vi.stubEnv("AI_PROVIDER", "bedrock");
    vi.stubEnv("BEDROCK_MODEL_ID", "global.amazon.nova-2-lite-v1:0");
    vi.stubEnv("AWS_REGION", "ap-southeast-5");
    vi.stubEnv("BEDROCK_REGION", "ap-southeast-1");
    expect(bedrockConfig()?.region).toBe("ap-southeast-1");
    vi.stubEnv("BEDROCK_REGION", "");
    expect(bedrockConfig()?.region).toBe("ap-southeast-5");
  });
});
