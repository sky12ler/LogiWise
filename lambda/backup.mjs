// Backs up the Turso database of this stack to S3: every table's schema and rows, read in one read
// transaction so the copy is consistent. Writes backups/turso-<target>-<UTC stamp>.json.gz to the
// private bucket; the bucket's rule on backups/ deletes copies after 30 days. Restore with
// infra/restore-turso-backup.mjs. Secrets are read from SSM and never logged.
import { gzipSync } from "node:zlib";
import { createClient } from "@libsql/client/web";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { GetParametersCommand, SSMClient } from "@aws-sdk/client-ssm";

const target = process.env.BACKUP_TARGET;
const bucket = process.env.BACKUP_BUCKET;
const region = process.env.SSM_REGION || undefined;

export const handler = async () => {
  const names = [`/logiwise-lambda/${target}/TURSO_DATABASE_URL`, `/logiwise-lambda/${target}/TURSO_AUTH_TOKEN`];
  const reply = await new SSMClient({ region }).send(new GetParametersCommand({ Names: names, WithDecryption: true }));
  const value = (name) => reply.Parameters?.find((p) => p.Name === name)?.Value;
  const url = value(names[0]); const authToken = value(names[1]);
  if (!url || !authToken) throw new Error("Missing Turso settings in SSM");
  const client = createClient({ url, authToken });
  const tx = await client.transaction("read");
  const dump = { format: "logiwise-turso-backup-v1", target, host: new URL(url.replace(/^libsql:/, "https:")).host, takenAt: new Date().toISOString(), tables: [], indexes: [] };
  try {
    const schema = (await tx.execute("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_litestream%' AND name NOT LIKE 'libsql_%' ORDER BY name")).rows;
    for (const row of schema.filter((r) => r.type === "index")) dump.indexes.push(String(row.sql));
    for (const row of schema.filter((r) => r.type === "table")) {
      const result = await tx.execute(`SELECT * FROM "${row.name}"`);
      dump.tables.push({
        name: String(row.name), sql: String(row.sql), columns: result.columns,
        // Values kept exactly; blobs as base64 so the file is plain JSON.
        rows: result.rows.map((r) => result.columns.map((c) => (r[c] instanceof ArrayBuffer ? { base64: Buffer.from(r[c]).toString("base64") } : typeof r[c] === "bigint" ? Number(r[c]) : r[c]))),
      });
    }
  } finally {
    tx.close();
    client.close();
  }
  const stamp = dump.takenAt.replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z").replace("T", "-");
  const key = `backups/turso-${target}-${stamp}.json.gz`;
  const body = gzipSync(JSON.stringify(dump));
  await new S3Client({ region }).send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: "application/gzip", ServerSideEncryption: "AES256", IfNoneMatch: "*" }));
  const rows = Object.fromEntries(dump.tables.map((t) => [t.name, t.rows.length]));
  console.log(JSON.stringify({ key, bytes: body.length, tables: dump.tables.length, rows }));
  return { key, rows };
};
