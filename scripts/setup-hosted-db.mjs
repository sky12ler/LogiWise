import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client/web";

for (const name of [".env.local", ".env"]) {
  const path = new URL(`../${name}`, import.meta.url);
  if (existsSync(path)) loadEnvFile(path);
}

const url = process.env.TURSO_DATABASE_URL?.trim();
const authToken = process.env.TURSO_AUTH_TOKEN?.trim();
if (!url || !/^(libsql|https?):\/\/[^\s]+$/.test(url) || !authToken) {
  console.error("Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in the environment or a local .env.local file.");
  process.exit(1);
}

const require = createRequire(import.meta.url);
const schema = fileURLToPath(new URL("../prisma/schema.prisma", import.meta.url));
const generated = spawnSync(process.execPath, [
  require.resolve("prisma/build/index.js"), "migrate", "diff", "--from-empty", "--to-schema-datamodel", schema, "--script",
], { encoding: "utf8", env: { ...process.env, RUST_LOG: process.env.RUST_LOG || "info" } });
if (generated.status !== 0 || !generated.stdout?.trim()) {
  console.error("Could not generate the hosted SQLite schema. Run npm ci and verify the local Prisma installation.");
  process.exit(1);
}

const sql = generated.stdout.replace(/\r\n/g, "\n").trim();
const signature = createHash("sha256").update(sql).digest("hex");
let client;
let transaction;

try {
  client = createClient({ url, authToken });
  transaction = await client.transaction("write");
  const { rows: tables } = await transaction.execute(
    "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT GLOB 'sqlite_*'",
  );
  if (!tables.length) {
    await transaction.executeMultiple(sql);
    await transaction.execute("CREATE TABLE _logiwise_setup (schema_signature TEXT PRIMARY KEY)");
    await transaction.execute({ sql: "INSERT INTO _logiwise_setup (schema_signature) VALUES (?)", args: [signature] });
    await transaction.commit();
    console.log("Hosted LogiWise schema initialised.");
  } else if (tables.some(({ name }) => name === "_logiwise_setup") &&
    (await transaction.execute("SELECT schema_signature FROM _logiwise_setup")).rows[0]?.schema_signature === signature) {
    await transaction.rollback();
    console.log("Hosted LogiWise schema is already initialised.");
  } else {
    console.error("This database already contains tables or has a different LogiWise schema. Choose a new demo database or apply a reviewed migration.");
    process.exitCode = 1;
  }
} catch {
  console.error("Hosted database setup failed. Check the database URL, token write permissions, and connectivity.");
  process.exitCode = 1;
} finally {
  transaction?.close();
  client?.close();
}
