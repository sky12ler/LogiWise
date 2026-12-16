import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DeleteObjectCommand, GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

/**
 * Where case evidence files are kept. When EVIDENCE_BUCKET is set (the Lambda hosting), files go to
 * that private S3 bucket under EVIDENCE_PREFIX. Otherwise they stay on the local disk in
 * .logiwise-evidence/, as before, so local development and tests need no AWS access.
 */
export type EvidenceStore = {
  save(id: string, bytes: Buffer, mimeType: string): Promise<void>;
  open(id: string): Promise<Uint8Array | null>;
  remove(id: string): Promise<void>;
};

function diskStore(folder: string): EvidenceStore {
  return {
    async save(id, bytes) {
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, id), bytes, { flag: "wx" });
    },
    async open(id) {
      const bytes = await readFile(join(folder, id)).catch(() => null);
      return bytes ? new Uint8Array(bytes) : null;
    },
    async remove(id) {
      await unlink(join(folder, id)).catch(() => undefined);
    },
  };
}

export function s3Store(client: Pick<S3Client, "send">, bucket: string, prefix: string): EvidenceStore {
  const key = (id: string) => `${prefix}${id}`;
  return {
    async save(id, bytes, mimeType) {
      // IfNoneMatch keeps the old "never overwrite" behaviour of the disk store.
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key(id), Body: bytes, ContentType: mimeType, IfNoneMatch: "*", ServerSideEncryption: "AES256" }));
    },
    async open(id) {
      try {
        const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key(id) }));
        return response.Body ? await response.Body.transformToByteArray() : null;
      } catch (error) {
        if (error instanceof NoSuchKey || (error as { name?: string }).name === "NoSuchKey") return null;
        throw error;
      }
    },
    async remove(id) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key(id) })).catch(() => undefined);
    },
  };
}

let cached: EvidenceStore | undefined;
export function evidenceStore(): EvidenceStore {
  if (cached) return cached;
  const bucket = process.env.EVIDENCE_BUCKET?.trim();
  if (!bucket) return (cached = diskStore(join(process.cwd(), ".logiwise-evidence")));
  const prefix = process.env.EVIDENCE_PREFIX?.trim() || "evidence/";
  // EVIDENCE_REGION: the bucket's region when the function runs in another one.
  const region = process.env.EVIDENCE_REGION?.trim() || undefined;
  return (cached = s3Store(new S3Client({ maxAttempts: 3, region }), bucket, prefix.endsWith("/") ? prefix : `${prefix}/`));
}
